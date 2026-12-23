import {
  candle,
  funding,
  exchanges,
  intervals,
  type Exchange,
  type Interval,
  type Row,
} from './model.js';

export const candleColumns = [
  'exchange',
  'market',
  'symbol',
  'interval',
  'openTimeMs',
  'openTimeIso',
  'open',
  'high',
  'low',
  'close',
  'volume',
  'quoteVolume',
] as const;
export const fundingColumns = [
  'exchange',
  'symbol',
  'fundingTimeMs',
  'fundingTimeIso',
  'fundingRate',
  'fundingIntervalHours',
  'markPrice',
] as const;
export type Kind = 'candles' | 'funding';
export const columns = (kind: Kind) => (kind === 'candles' ? candleColumns : fundingColumns);
const optional = (v: unknown) => (v == null || v === '' ? undefined : v);
export function validateSeries(exchange: unknown, symbol: unknown) {
  if (!exchanges.includes(exchange as Exchange)) throw new Error(`Unknown exchange: ${exchange}`);
  if (typeof symbol !== 'string' || !symbol.trim() || symbol !== symbol.trim())
    throw new Error('Expected native symbol');
}
export function validateCandle(market: unknown, interval: unknown) {
  if (market !== 'spot' && market !== 'perp') throw new Error('Expected market spot or perp');
  if (!intervals.includes(interval as Interval)) throw new Error(`Unknown interval: ${interval}`);
}
export function decodeRow(input: unknown): Row {
  if (input === null || typeof input !== 'object') throw new Error('Expected market data record');
  const r = input as Record<string, unknown>;
  validateSeries(r.exchange, r.symbol);
  const series = { exchange: r.exchange as Exchange, symbol: r.symbol as string };
  if ('openTimeMs' in r) {
    validateCandle(r.market, r.interval);
    const row = candle(
      { ...series, market: r.market as 'spot' | 'perp', interval: r.interval as Interval },
      r.openTimeMs,
      r.open,
      r.high,
      r.low,
      r.close,
      r.volume,
      optional(r.quoteVolume),
    );
    if (row.openTimeIso !== r.openTimeIso) throw new Error('Inconsistent candle ISO timestamp');
    return row;
  }
  const hours =
    optional(r.fundingIntervalHours) === undefined ? undefined : Number(r.fundingIntervalHours);
  if (hours !== undefined && !(Number.isFinite(hours) && hours > 0))
    throw new Error('Invalid funding interval');
  const row = funding(series, r.fundingTimeMs, r.fundingRate, hours, optional(r.markPrice));
  if (row.fundingTimeIso !== r.fundingTimeIso) throw new Error('Inconsistent funding ISO timestamp');
  return row;
}
