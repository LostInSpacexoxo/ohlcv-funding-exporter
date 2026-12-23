#!/usr/bin/env node
import { parseArgs, type ParseArgsConfig } from 'node:util';
import {
  detectFormat,
  exchanges,
  exportCandles,
  exportFundingRates,
  intervals,
  symbols,
  verifyExport,
  type Audit,
  type Exchange,
  type Format,
  type Interval,
  type Market,
} from './index.js';

const help = `ohlcv-funding-exporter 0.1.0

  candles   --exchange ID --market spot|perp --symbol SYMBOL --interval INTERVAL
  funding   --exchange ID --symbol SYMBOL
  verify    --in FILE [--input-format csv|jsonl|sqlite] [--format table|json]
  exchanges

Exports require --start ISO|ms --end ISO|ms --out FILE. The end is exclusive.
  --format csv|jsonl|sqlite       Defaults to the output file extension
  --page-limit N --max-pages N --rate-limit-ms N
  --max-retries N --base-backoff-ms N
  --resume [--checkpoint PATH]   SQLite stores checkpoints inside the database
  --fixture PATH                 Use offline history
  --funding-interval-hours N     Expected cadence for funding gap checks
  --help                         Show usage`;

type Options = NonNullable<ParseArgsConfig['options']>;
function args(argv: string[], strings: string[], booleans: string[] = []) {
  const options: Options = {};
  for (const key of strings) options[key] = { type: 'string' };
  for (const key of booleans) options[key] = { type: 'boolean' };
  return parseArgs({ args: argv, options, strict: true }).values;
}
function auditTable(report: Audit) {
  const iso = (ms: number | null) => (ms === null ? '-' : new Date(ms).toISOString());
  const lines = [
    `Rows          ${report.rows}`,
    `First (UTC)   ${iso(report.firstTimeMs)}`,
    `Last (UTC)    ${iso(report.lastTimeMs)}`,
    `Duplicates    ${report.duplicates}`,
    `Out of order  ${report.outOfOrder}`,
    `Gap ranges    ${report.gaps.length}`,
  ];
  for (const gap of report.gaps)
    lines.push(
      `${gap.series}  ${iso(gap.firstMissingMs)} .. ${iso(gap.lastMissingMs)}  (${gap.count} missing)`,
    );
  return lines.join('\n');
}
async function main([command, ...rest]: string[]) {
  if (!command || command === '--help' || command === '-h' || rest.includes('--help'))
    return console.log(help);
  if (command === 'exchanges') {
    args(rest, []);
    console.log(
      [
        'Exchange     Spot             Perp                 Intervals',
        ...exchanges.map(
          (e) =>
            e.padEnd(13) + symbols[e].spot.padEnd(17) + symbols[e].perp.padEnd(21) + intervals.join(','),
        ),
      ].join('\n'),
    );
    return;
  }
  if (command === 'verify') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        in: { type: 'string' },
        format: { type: 'string', default: 'table' },
        'input-format': { type: 'string' },
        'funding-interval-hours': { type: 'string' },
      },
    });
    const path = values.in ?? positionals[0];
    if (!path || positionals.length > (values.in ? 0 : 1))
      throw new Error('verify requires one input file');
    const format = values['input-format'] ?? detectFormat(path);
    if (!['csv', 'jsonl', 'sqlite'].includes(format)) throw new Error('Unknown input format');
    if (!['json', 'table'].includes(values.format!)) throw new Error('Expected table or json');
    const audit = await verifyExport(
      path,
      format as Format,
      values['funding-interval-hours'] === undefined
        ? undefined
        : Number(values['funding-interval-hours']),
    );
    return console.log(values.format === 'json' ? JSON.stringify(audit) : auditTable(audit));
  }
  if (command !== 'candles' && command !== 'funding') throw new Error(`Unknown command: ${command}`);
  const common = [
    'exchange',
    'symbol',
    'start',
    'end',
    'out',
    'format',
    'checkpoint',
    'fixture',
    'page-limit',
    'max-pages',
    'rate-limit-ms',
    'max-retries',
    'base-backoff-ms',
  ];
  const values = args(
    rest,
    [...common, ...(command === 'candles' ? ['market', 'interval'] : ['funding-interval-hours'])],
    ['resume'],
  );
  const string = (k: string) => values[k] as string | undefined;
  const required = (k: string) => {
    const v = string(k);
    if (!v) throw new Error(`Missing --${k}`);
    return v;
  };
  const number = (k: string) => (string(k) === undefined ? undefined : Number(required(k)));
  const options = {
    exchange: required('exchange') as Exchange,
    symbol: required('symbol'),
    start: required('start'),
    end: required('end'),
    out: required('out'),
    format: string('format') as Format | undefined,
    fixture: string('fixture'),
    checkpoint: string('checkpoint'),
    resume: values.resume === true,
    pageLimit: number('page-limit'),
    maxPages: number('max-pages'),
    rateLimitMs: number('rate-limit-ms'),
    maxRetries: number('max-retries'),
    baseBackoffMs: number('base-backoff-ms'),
    expectedFundingHours: number('funding-interval-hours'),
  };
  const result =
    command === 'candles'
      ? await exportCandles({
          ...options,
          market: required('market') as Market,
          interval: required('interval') as Interval,
        })
      : await exportFundingRates(options);
  console.log(JSON.stringify(result));
}
main(process.argv.slice(2)).catch((error: unknown) => {
  const e = error as { message?: string; response?: { status?: number }; status?: number };
  const status = e?.response?.status ?? e?.status;
  console.error(
    `Export failed: ${e?.message ?? (typeof error === 'string' ? error : 'Request rejected')}${status ? ' (HTTP ' + status + ')' : ''}`,
  );
  process.exitCode = 1;
});
