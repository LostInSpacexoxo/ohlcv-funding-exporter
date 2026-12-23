import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, extname, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import initSqlJs, { type Database } from 'sql.js';
import lockfile from 'proper-lockfile';
import { auditRows } from './audit.js';
import { seriesKey, timeOf, type Format, type Row } from './model.js';
import { candleColumns, columns, decodeRow, fundingColumns, type Kind } from './records.js';

export interface Checkpoint {
  nextStart: number;
  page: number;
  limit: number;
  end: number;
}
type Checkpoints = Record<string, Checkpoint>;
export interface Sink {
  checkpoint(key: string): Checkpoint | undefined;
  save(rows: Row[], key: string, state: Checkpoint): Promise<void>;
  rows(): Row[];
  close(): Promise<void>;
}
export function detectFormat(path: string): Format {
  switch (extname(path).toLowerCase()) {
    case '.csv':
      return 'csv';
    case '.jsonl':
    case '.ndjson':
      return 'jsonl';
    case '.db':
    case '.sqlite':
    case '.sqlite3':
      return 'sqlite';
    default:
      throw new Error('Unknown file extension. Specify the input format.');
  }
}
async function existing(path: string) {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
async function atomic(path: string, data: string | Uint8Array) {
  const temp = path + '.' + randomUUID() + '.tmp';
  const file = await open(temp, 'wx');
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
    if (process.platform !== 'win32') {
      const dir = await open(dirname(path), 'r');
      try {
        await dir.sync();
      } finally {
        await dir.close();
      }
    }
  } finally {
    await rm(temp, { force: true });
  }
}
function flatRows(data: Buffer, format: 'csv' | 'jsonl', kind?: Kind): Row[] {
  const content = data.toString('utf8');
  if (format === 'jsonl')
    return content
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line, i) => {
        try {
          return decodeRow(JSON.parse(line));
        } catch (e) {
          throw new Error(`Invalid JSONL line ${i + 1}: ${(e as Error).message}`);
        }
      });
  const result: unknown[] = parse(content, {
    bom: true,
    skip_empty_lines: true,
    columns: (header: string[]) => {
      const expected = columns(kind ?? (header.includes('openTimeMs') ? 'candles' : 'funding'));
      if (expected.some((k) => !header.includes(k)) || header.length !== expected.length)
        throw new Error('Unexpected CSV columns for this export');
      return header;
    },
  });
  return result.map(decodeRow);
}
let engine: ReturnType<typeof initSqlJs> | undefined;
async function database(data?: Buffer) {
  const SQL = await (engine ??= initSqlJs());
  return new SQL.Database(data);
}
function select(db: Database, sql: string) {
  const stmt = db.prepare(sql);
  const rows = [];
  try {
    while (stmt.step()) rows.push(stmt.getAsObject());
  } finally {
    stmt.free();
  }
  return rows;
}
function dbRows(db: Database) {
  return [
    ...select(db, 'SELECT * FROM candles ORDER BY openTimeMs'),
    ...select(db, 'SELECT * FROM funding_rates ORDER BY fundingTimeMs'),
  ]
    .map(decodeRow)
    .sort((a, b) => timeOf(a) - timeOf(b));
}
export async function readExport(path: string, format = detectFormat(path)): Promise<Row[]> {
  const data = await readFile(path);
  if (format !== 'sqlite') return flatRows(data, format);
  const db = await database(data);
  try {
    return dbRows(db);
  } finally {
    db.close();
  }
}
export async function verifyExport(
  path: string,
  format = detectFormat(path),
  expectedFundingHours?: number,
) {
  return auditRows(await readExport(path, format), expectedFundingHours);
}
function sqlSink(db: Database, path: string, kind: Kind): Omit<Sink, 'close'> {
  db.run(`CREATE TABLE IF NOT EXISTS candles (
    exchange TEXT NOT NULL, market TEXT NOT NULL, symbol TEXT NOT NULL, interval TEXT NOT NULL,
    openTimeMs INTEGER NOT NULL, openTimeIso TEXT NOT NULL, open TEXT NOT NULL, high TEXT NOT NULL,
    low TEXT NOT NULL, close TEXT NOT NULL, volume TEXT NOT NULL, quoteVolume TEXT,
    PRIMARY KEY(exchange,market,symbol,interval,openTimeMs));
    CREATE TABLE IF NOT EXISTS funding_rates (
    exchange TEXT NOT NULL, symbol TEXT NOT NULL, fundingTimeMs INTEGER NOT NULL, fundingTimeIso TEXT NOT NULL,
    fundingRate TEXT NOT NULL, fundingIntervalHours REAL, markPrice TEXT, PRIMARY KEY(exchange,symbol,fundingTimeMs));
    CREATE TABLE IF NOT EXISTS export_checkpoints (stream TEXT PRIMARY KEY, state TEXT NOT NULL);`);
  const table = kind === 'candles' ? 'candles' : 'funding_rates';
  const cols = columns(kind);
  return {
    checkpoint(key) {
      const result = db.exec('SELECT state FROM export_checkpoints WHERE stream=?', [key]);
      return result.length ? JSON.parse(String(result[0].values[0][0])) : undefined;
    },
    rows: () => dbRows(db),
    async save(rows, key, state) {
      db.run('BEGIN');
      try {
        const insert = db.prepare(
          `INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
        );
        try {
          for (const row of rows) insert.run(cols.map((k) => row[k as keyof Row] ?? null));
        } finally {
          insert.free();
        }
        db.run('INSERT OR REPLACE INTO export_checkpoints VALUES (?,?)', [key, JSON.stringify(state)]);
        db.run('COMMIT');
      } catch (e) {
        db.run('ROLLBACK');
        throw e;
      }
      await atomic(path, db.export());
    },
  };
}
async function flatSink(
  path: string,
  format: 'csv' | 'jsonl',
  kind: Kind,
  checkpoint: string,
  data?: Buffer,
): Promise<Omit<Sink, 'close'>> {
  const byKey = new Map<string, Row>();
  const merge = (r: Row) => byKey.set(seriesKey(r) + ':' + timeOf(r), r);
  const initial = data ? flatRows(data, format, kind) : [];
  initial.forEach(merge);
  const saved = await existing(checkpoint);
  const states: Checkpoints = saved ? JSON.parse(saved.toString()) : {};
  const prefix = JSON.stringify(relative(dirname(checkpoint), path)) + ':';
  if (!data) for (const key of Object.keys(states)) if (key.startsWith(prefix)) delete states[key];
  const sorted = () =>
    [...byKey.values()].sort(
      (a, b) => timeOf(a) - timeOf(b) || seriesKey(a).localeCompare(seriesKey(b)),
    );
  return {
    checkpoint: (key) => states[prefix + key],
    rows: sorted,
    async save(rows, key, state) {
      rows.forEach(merge);
      const all = sorted();
      const content =
        format === 'csv'
          ? stringify(all, { columns: [...columns(kind)], header: true })
          : all.map((r) => JSON.stringify(r) + '\n').join('');
      await atomic(path, content);
      states[prefix + key] = state;
      await atomic(checkpoint, JSON.stringify(states, null, 2) + '\n');
    },
  };
}
export async function openSink(
  path: string,
  format: Format,
  kind: Kind,
  checkpoint?: string,
): Promise<Sink> {
  if (!['csv', 'jsonl', 'sqlite'].includes(format)) throw new Error('Unknown output format');
  if (checkpoint && format === 'sqlite') throw new Error('SQLite uses the export_checkpoints table');
  const sidecar = resolve(checkpoint ?? path + '.checkpoint.json');
  if (resolve(path) === sidecar) throw new Error('Checkpoint must have a separate path');
  const paths = format === 'sqlite' ? [resolve(path)] : [resolve(path), sidecar].sort();
  const releases: (() => Promise<void>)[] = [];
  let db: Database | undefined;
  const close = async () => {
    try {
      db?.close();
    } finally {
      for (const release of releases.reverse()) await release();
    }
  };
  try {
    for (const target of paths) {
      await mkdir(dirname(target), { recursive: true });
      releases.push(await lockfile.lock(target, { realpath: false }));
    }
    const data = await existing(path);
    const sink =
      format === 'sqlite'
        ? sqlSink((db = await database(data)), path, kind)
        : await flatSink(path, format, kind, sidecar, data);
    return { ...sink, close };
  } catch (e) {
    await close();
    throw e;
  }
}
