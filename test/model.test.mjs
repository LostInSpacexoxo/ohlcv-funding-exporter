import test from 'node:test';
import assert from 'node:assert/strict';
import { candle, funding, timestamp } from '../dist/model.js';

test('normalizes units explicitly and preserves decimal text', () => {
  const series = { exchange: 'binance', market: 'spot', symbol: 'BTCUSDT', interval: '1m' };
  const t = timestamp('2025-01-01T01:00:00+01:00');
  const row = candle(series, t, '1.0000000000000000006', '2', '1', '1.2', '30.00');
  assert.equal(row.open, '1.0000000000000000006');
  assert.equal(row.openTimeIso, '2025-01-01T00:00:00.000Z');
  assert.equal(funding(series, t, '-1e-8').fundingRate, '-1e-8');
  assert.throws(() => timestamp('2025-01-01T01:00'));
  assert.throws(() => candle(series, t, null, '2', '1', '2', '3'));
});
