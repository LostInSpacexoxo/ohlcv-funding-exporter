import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const project = resolve('.');
const tmp = await mkdtemp(join(tmpdir(), 'ohlcv-package-'));
const run = (bin, args, cwd, offline = false) =>
  execFileSync(bin, args, {
    cwd,
    encoding: 'utf8',
    env: offline
      ? {
          ...process.env,
          NODE_OPTIONS:
            '--import ' + JSON.stringify(pathToFileURL(join(project, 'test', 'offline.mjs')).href),
        }
      : process.env,
  });
const npm = (args, cwd) => run(process.execPath, [process.env.npm_execpath, ...args], cwd);
try {
  npm(['pack', '--pack-destination', tmp, '--silent'], project);
  const head = run('git', ['rev-parse', 'HEAD'], project).trim();
  for (const source of ['tarball', 'git']) {
    const cwd = join(tmp, source);
    await mkdir(cwd);
    await writeFile(
      join(cwd, 'package.json'),
      JSON.stringify({ name: 'history-consumer', version: '1.0.0', private: true, type: 'module' }),
    );
    const spec =
      source === 'git'
        ? 'git+' + pathToFileURL(project).href + '#' + head
        : join(tmp, 'ohlcv-funding-exporter-0.1.0.tgz');
    npm(['install', '--no-audit', '--no-fund', spec], cwd);
    const cli = (args) =>
      run(
        join(
          cwd,
          'node_modules',
          '.bin',
          process.platform === 'win32' ? 'ohlcv-funding-exporter.cmd' : 'ohlcv-funding-exporter',
        ),
        args,
        cwd,
        true,
      );
    assert.match(cli(['--help']), /funding/);
    const fixture = join(cwd, 'node_modules', 'ohlcv-funding-exporter', 'fixtures', 'history.json');
    const base = [
      '--exchange',
      'binance',
      '--symbol',
      'BTCUSDT',
      '--start',
      '2025-01-01',
      '--end',
      '2025-01-02',
      '--fixture',
      fixture,
    ];
    assert.equal(
      JSON.parse(
        cli(['candles', ...base, '--market', 'spot', '--interval', '1m', '--out', 'history.db']),
      ).rows,
      3,
    );
    assert.equal(JSON.parse(cli(['funding', ...base, '--out', 'history.db'])).rows, 3);
    assert.equal(JSON.parse(cli(['verify', '--in', 'history.db', '--format', 'json'])).rows, 6);
    run(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import assert from 'node:assert/strict';
      import * as api from 'ohlcv-funding-exporter';
      assert.equal(api.exchanges.length,10);
      assert.equal(api.intervals.length,6);
      for(const k of ['createAdapters','fixtureAdapter','exportCandles','exportFundingRates','checkCandleGaps','checkFundingGaps','verifyExport','readExport','openSink'])
        assert.equal(typeof api[k],'function',k);
      await api.fixtureAdapter();
    `,
      ],
      cwd,
      true,
    );
    await writeFile(
      join(cwd, 'consumer.mts'),
      `
      import { createAdapters, exportCandles, type Candle, checkCandleGaps } from 'ohlcv-funding-exporter';
      const adapter = createAdapters({clients: {binanceSpot: {getKlines: async () => []}}}).binance;
      const candles: Candle[] = [];
      const missing = checkCandleGaps(candles).gaps;
      const result = await exportCandles({adapter, exchange: 'binance', market: 'spot', symbol: 'BTCUSDT',
        interval: '1m', start: 0, end: 60000, out: 'test.csv'});
      const complete: boolean = result.complete;
    `,
    );
    run(
      process.execPath,
      [
        join(project, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--module',
        'NodeNext',
        '--target',
        'ES2022',
        '--strict',
        '--skipLibCheck',
        '--noEmit',
        'consumer.mts',
      ],
      cwd,
      true,
    );
    console.log(source + ' install passed CLI, fixture, SQLite, ESM and TypeScript checks');
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}
