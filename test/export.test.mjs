import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  exportCandles,
  exportFundingRates,
  fixtureAdapter,
  readExport,
  verifyExport,
  checkFundingGaps,
  withBackoff,
  openSink,
  symbols,
  exchanges,
} from '../dist/index.js';

const start = Date.UTC(2025, 0, 1),
  end = start + 86_400_000;
const options = {
  exchange: 'binance',
  symbol: 'BTCUSDT',
  market: 'spot',
  interval: '1m',
  start,
  end,
  rateLimitMs: 0,
  pageLimit: 1,
};
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ohlcv-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
for (const format of ['csv', 'jsonl', 'sqlite']) {
  test(format + ' preserves data and durable checkpoints across interruption and overlap', async (t) => {
    const out = join(await directory(t), 'history.' + format);
    const fixture = await fixtureAdapter();
    let fail = true;
    const calls = [];
    const adapter = {
      ...fixture,
      async candles(q) {
        calls.push(q.start);
        if (fail && calls.length === 2) throw new Error('test interruption');
        return fixture.candles(q);
      },
    };
    const o = { ...options, adapter, out };
    await assert.rejects(exportCandles(o), /interruption/);
    const [first] = await readExport(out);
    assert.equal(first.volume, '1.028500000000000001');
    fail = false;
    const partial = await exportCandles({ ...o, resume: true, maxPages: 1 });
    assert.equal(partial.complete, false);
    assert.equal(calls[2], calls[1]);
    assert.ok(calls[2] > start);
    const done = await exportCandles({ ...o, resume: true });
    assert.equal(done.complete, true);
    assert.equal(done.rows, 3);
    assert.equal(done.gaps[0].firstMissingMs, start + 120_000);
    assert.equal((await exportCandles({ ...o, resume: true })).pages, 0);
    const replacement = {
      ...adapter,
      async candles(q) {
        const result = await fixture.candles(q);
        return { ...result, rows: result.rows.map((r) => ({ ...r, open: '93000.00000000000001' })) };
      },
    };
    await exportCandles({ ...o, adapter: replacement });
    const rows = await readExport(out);
    assert.deepEqual(
      rows.map((r) => r.openTimeMs),
      [start, start + 60_000, start + 180_000],
    );
    assert.ok(rows.every((r) => r.open === '93000.00000000000001'));
    const fundingOut = format === 'sqlite' ? out : join(await directory(t), 'rates.' + format);
    const rateOptions = { ...o, out: fundingOut };
    const funding = await exportFundingRates({ ...rateOptions, end: start + 1, pageLimit: 1 });
    assert.equal(funding.rows, 1);
    const extended = await exportFundingRates({ ...rateOptions, resume: true });
    assert.equal(extended.rows, 3);
    assert.equal(extended.pages, 2);
    assert.equal((await exportFundingRates({ ...rateOptions, resume: true })).pages, 0);
    const audit = await verifyExport(fundingOut);
    assert.equal(audit.rows, format === 'sqlite' ? 6 : 3);
    assert.equal(audit.duplicates + audit.outOfOrder, 0);
    const rates = (await readExport(fundingOut)).filter((r) => 'fundingRate' in r);
    assert.equal(rates[1].fundingRate, '-0.00001230');
    assert.equal(rates[1].markPrice, '93504.12000000');
  });
}
test('reports raw duplicate keys and inversions per stream before sorting for gap detection', async (t) => {
  const out = join(await directory(t), 'input.jsonl');
  const adapter = await fixtureAdapter();
  await exportCandles({ ...options, adapter, out });
  const rows = await readExport(out);
  const mixed = [rows[2], { ...rows[2], market: 'perp' }, rows[0], rows[0], rows[1]];
  await writeFile(out, mixed.map((r) => JSON.stringify(r)).join('\n'));
  const r = await verifyExport(out);
  assert.deepEqual([r.rows, r.duplicates, r.outOfOrder, r.gaps.length], [5, 1, 1, 1]);
  const rate = { exchange: 'htx', symbol: 'BTC-USDT', fundingIntervalHours: 4, fundingRate: '0' };
  const gap = checkFundingGaps([0, 4, 12].map((h) => ({ ...rate, fundingTimeMs: start + h * 3600000 })));
  assert.equal(gap.gaps[0].firstMissingMs, start + 8 * 3600000);
});
test('all thirty bundled streams are usable', async () => {
  const adapter = await fixtureAdapter();
  for (const exchange of exchanges) {
    for (const market of ['spot', 'perp']) {
      const q = { ...options, limit: 10, page: 1, exchange, market, symbol: symbols[exchange][market] };
      assert.ok((await adapter.candles(q)).rows.length >= 3);
    }
    assert.equal(
      (
        await adapter.funding({
          ...options,
          exchange,
          symbol: symbols[exchange].perp,
          limit: 10,
          page: 1,
        })
      ).rows.length,
      3,
    );
  }
});
test('retry budget, exponential jitter, Retry-After seconds/date and permanent failures', async () => {
  const waits = [];
  let attempts = 0;
  const errors = [
    { response: { status: 429, headers: { 'Retry-After': '2' } } },
    { code: 'ECONNRESET' },
    { status: 503 },
  ];
  const value = await withBackoff(
    async () => {
      if (attempts < errors.length) throw errors[attempts++];
      return 7;
    },
    { maxRetries: 3, baseBackoffMs: 100 },
    async (ms) => waits.push(ms),
  );
  assert.equal(value, 7);
  assert.equal(waits[0], 2000);
  assert.ok(waits[1] >= 100 && waits[1] <= 200);
  assert.ok(waits[2] >= 200 && waits[2] <= 400);
  const date = new Date(Date.now() + 60_000).toUTCString();
  const transient = { status: 500, headers: { 'retry-after': date } };
  await assert.rejects(
    withBackoff(
      async () => {
        throw transient;
      },
      { maxRetries: 1 },
      async (ms) => assert.ok(ms >= 58000),
    ),
    (e) => e === transient,
  );
  await assert.rejects(
    withBackoff(
      async () => {
        throw new Error('invalid input');
      },
      {},
      () => assert.fail(),
    ),
    /invalid input/,
  );
});
test('concurrent writer fails without corrupting output or checkpoint', async (t) => {
  const out = join(await directory(t), 'data.csv');
  const sink = await openSink(out, 'csv', 'candles');
  try {
    await assert.rejects(openSink(out, 'csv', 'candles'), (e) => e.code === 'ELOCKED');
  } finally {
    await sink.close();
  }
  await exportCandles({ ...options, adapter: await fixtureAdapter(), out });
  assert.equal((await readExport(out)).length, 3);
  const before = await readFile(out);
  await assert.rejects(
    exportFundingRates({ ...options, adapter: await fixtureAdapter(), out }),
    /columns/,
  );
  assert.deepEqual(await readFile(out), before);
});
