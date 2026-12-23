import { setTimeout as sleep } from 'node:timers/promises';
import { createAdapters } from './adapters/index.js';
import { auditRows } from './audit.js';
import { fixtureAdapter } from './fixture.js';
import {
  integer,
  seriesKey,
  timeOf,
  timestamp,
  type Adapter,
  type CandleSeries,
  type Format,
  type Series,
  type Row,
} from './model.js';
import { validateCandle, validateSeries } from './records.js';
import { detectFormat, openSink } from './sinks.js';
import { withBackoff, type RetryOptions } from './retry.js';
import { resolve } from 'node:path';

export interface ExportOptions extends RetryOptions {
  start: string | number;
  end: string | number;
  out: string;
  format?: Format;
  resume?: boolean;
  pageLimit?: number;
  maxPages?: number;
  rateLimitMs?: number;
  checkpoint?: string;
  adapter?: Adapter;
  fixture?: string;
  expectedFundingHours?: number;
}
export async function exportCandles(options: ExportOptions & CandleSeries) {
  const { exchange, symbol, market, interval } = options;
  validateCandle(market, interval);
  return run({ exchange, symbol, market, interval }, options);
}
export async function exportFundingRates(options: ExportOptions & Series) {
  return run({ exchange: options.exchange, symbol: options.symbol }, options);
}
async function run(series: Series | CandleSeries, o: ExportOptions) {
  validateSeries(series.exchange, series.symbol);
  const start = timestamp(o.start),
    end = timestamp(o.end);
  if (end <= start) throw new Error('End must be after start');
  const pageLimit = integer(o.pageLimit ?? 200, 'pageLimit', 1);
  const maxPages = integer(o.maxPages ?? Number.MAX_SAFE_INTEGER, 'maxPages', 1);
  const rate = integer(o.rateLimitMs ?? 100, 'rateLimitMs');
  const retry = {
    maxRetries: integer(o.maxRetries ?? 3, 'maxRetries'),
    baseBackoffMs: integer(o.baseBackoffMs ?? 250, 'baseBackoffMs'),
  };
  if (
    o.expectedFundingHours !== undefined &&
    !(Number.isFinite(o.expectedFundingHours) && o.expectedFundingHours > 0)
  )
    throw new Error('Invalid expected funding hours');
  const fixture = o.fixture;
  if (
    fixture &&
    [o.out, o.checkpoint ?? o.out + '.checkpoint.json'].some((p) => resolve(p) === resolve(fixture))
  )
    throw new Error('Fixture must have a separate path');
  const adapter =
    o.adapter ?? (o.fixture ? await fixtureAdapter(o.fixture) : createAdapters()[series.exchange]);
  const key = seriesKey(series);
  const checkpointKey = JSON.stringify([key, start]);
  const sink = await openSink(
    o.out,
    o.format ?? detectFormat(o.out),
    'market' in series ? 'candles' : 'funding',
    o.checkpoint,
  );
  try {
    const saved = o.resume ? sink.checkpoint(checkpointKey) : undefined;
    let cursor = saved ? integer(saved.nextStart, 'checkpoint cursor') : start;
    let page = saved ? integer(saved.page, 'checkpoint page', 1) : 1;
    let segmentEnd = page > 1 && saved ? saved.end : end;
    let limit = page > 1 && saved ? saved.limit : pageLimit;
    if (page > 1 && end < segmentEnd)
      throw new Error('Resume this paged query with its original or a later end');
    let pages = 0;
    while (cursor < end && pages < maxPages) {
      if (pages && rate) await sleep(rate);
      const range = { start: cursor, end: segmentEnd, page, limit };
      const response = await withBackoff(
        (): Promise<{ rows: Row[]; nextStart: number; nextPage?: number }> =>
          'market' in series
            ? adapter.candles({ ...series, ...range })
            : adapter.funding({ ...series, ...range }),
        retry,
      );
      const next = integer(response.nextStart, 'page cursor');
      const nextPage = integer(response.nextPage ?? 1, 'page number', 1);
      if (next < cursor || next > segmentEnd || (next === cursor && nextPage <= page))
        throw new Error('Adapter returned a non-advancing page');
      if (
        response.rows.some((r) => seriesKey(r) !== key || timeOf(r) < cursor || timeOf(r) >= segmentEnd)
      )
        throw new Error('Adapter returned rows outside the requested series or range');
      await sink.save(response.rows, checkpointKey, {
        nextStart: next,
        page: nextPage,
        limit,
        end: segmentEnd,
      });
      cursor = next;
      page = nextPage;
      pages++;
      if (cursor >= segmentEnd) {
        segmentEnd = end;
        limit = pageLimit;
      }
    }
    const rows = sink
      .rows()
      .filter((r) => seriesKey(r) === key && timeOf(r) >= start && timeOf(r) < end);
    return { pages, complete: cursor >= end, ...auditRows(rows, o.expectedFundingHours) };
  } finally {
    await sink.close();
  }
}
