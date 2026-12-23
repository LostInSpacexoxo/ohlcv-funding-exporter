import {
  minutes,
  timeOf,
  type CandleSeries,
  type Series,
  type PageRequest,
  type Row,
} from '../model.js';

export type CandleQuery = CandleSeries & PageRequest;
export type FundingQuery = Series & PageRequest;
export const hour = 3_600_000;
export const seconds = (ms: number) => Math.floor(ms / 1000);

export function window(q: PageRequest, step: number, cap: number) {
  const limit = Math.min(q.limit, cap);
  const end = Math.min(q.end, q.start + limit * step);
  return {
    start: q.start,
    end,
    limit,
    last: end - 1,
    from: Math.ceil(q.start / 1000),
    to: seconds(end - 1),
  };
}
export function candleWindow(q: CandleQuery, cap: number) {
  return window(q, minutes[q.interval] * 60_000, cap);
}
export function page<T extends Row>(rows: T[], start: number, end: number) {
  return { rows: rows.filter((r) => timeOf(r) >= start && timeOf(r) < end), nextStart: end };
}
export function localPage<T extends Row>(all: T[], q: PageRequest) {
  const sorted = page(all, q.start, q.end).rows.sort((a, b) => timeOf(a) - timeOf(b));
  const next = sorted[q.limit];
  if (!next) return { rows: sorted, nextStart: q.end };
  const through = timeOf(sorted[q.limit - 1]);
  return { rows: sorted.filter((r) => timeOf(r) <= through), nextStart: through + 1 };
}
