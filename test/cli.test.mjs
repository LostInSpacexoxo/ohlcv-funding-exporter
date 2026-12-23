import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const cli = resolve('dist/cli.js');
const run = (args) => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
test('CLI exports both commands, resumes, audits each output format and lists venues', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ohlcv-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.match(run(['--help']), /candles/);
  assert.equal(run(['exchanges']).trim().split('\n').length, 11);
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
    resolve('fixtures/history.json'),
  ];
  for (const format of ['csv', 'jsonl', 'sqlite']) {
    const out = join(dir, format + '.' + format);
    const cmd = ['candles', ...base, '--market', 'spot', '--interval', '1m', '--out', out];
    assert.equal(JSON.parse(run(cmd)).rows, 3);
    assert.equal(JSON.parse(run([...cmd, '--resume'])).pages, 0);
    const audit = JSON.parse(run(['verify', out, '--format', 'json']));
    assert.equal(audit.gaps[0].count, 1);
    const fundingOut = format === 'sqlite' ? out : join(dir, 'funding.' + format);
    assert.equal(JSON.parse(run(['funding', ...base, '--out', fundingOut])).rows, 3);
    assert.match(run(['verify', '--in', fundingOut]), /Out of order  0/);
  }
  for (const args of [
    ['funding', ...base, '--api-key', 'unused'],
    ['candles', ...base, '--out', join(dir, 'a.csv'), '--interval', '2m', '--market', 'spot'],
  ]) {
    const p = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.equal(p.status, 1);
    assert.match(p.stderr, /Unknown option|Unknown interval/);
  }
});
