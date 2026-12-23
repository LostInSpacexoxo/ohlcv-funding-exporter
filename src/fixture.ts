import { readFile } from 'node:fs/promises';
import { decodeRow } from './records.js';
import { seriesKey, type Adapter, type Candle, type FundingRate } from './model.js';
import { localPage } from './adapters/pages.js';

export async function fixtureAdapter(
  path: string | URL = new URL('../fixtures/history.json', import.meta.url),
): Promise<Adapter> {
  const data = JSON.parse(await readFile(path, 'utf8'));
  const candles: Candle[] = data.candles.map((r: unknown) => {
    const row = decodeRow(r);
    if (!('interval' in row)) throw new Error('Expected fixture candle');
    return row;
  });
  const funding: FundingRate[] = data.funding.map((r: unknown) => {
    const row = decodeRow(r);
    if (!('fundingRate' in row)) throw new Error('Expected fixture funding record');
    return row;
  });
  return {
    candles: async (q) =>
      localPage(
        candles.filter((r) => seriesKey(r) === seriesKey(q)),
        q,
      ),
    funding: async (q) =>
      localPage(
        funding.filter((r) => r.exchange === q.exchange && r.symbol === q.symbol),
        q,
      ),
  };
}
