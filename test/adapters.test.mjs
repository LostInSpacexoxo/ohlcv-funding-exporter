import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAdapters,
  exchanges,
  symbols,
  exportCandles,
  exportFundingRates,
  readExport,
} from '../dist/index.js';
import { parseWire } from '../dist/adapters/clients.js';

const start = Date.UTC(2025, 0, 1),
  hour = 3600000;
const o = '1.000000000000000001',
  h = '3',
  l = '0.5',
  c = '2',
  v = '6',
  quote = '12',
  rate = '-0.00000000001000';
const common = (t) => [t, o, h, l, c, v, quote];
const sec = (t) => t / 1000;
const result = (list) => ({ retCode: 0, result: { list } });
const info = (x) => x;
const data = (data) => ({ data });
const krakenFunding = (rows) => ({ result: 'success', rates: rows });
const chart = (rows) =>
  Object.fromEntries(
    ['ticks', 'open', 'high', 'low', 'close', 'volume', 'cost'].map((k, i) => [
      k,
      rows.map((r) => r[i]),
    ]),
  );
const cObject = (t) => ({
  id: sec(t),
  open: o,
  high: h,
  low: l,
  close: c,
  amount: v,
  vol: quote,
  trade_turnover: quote,
});
const cKraken = (t) => ({ time: t, open: o, high: h, low: l, close: c, volume: v });
const okxCandle = (t) => [t, o, h, l, c, v, v, quote, '1'];
// Each descriptor represents the pinned SDK's method, native row and response envelope.
const venues = {
  gateio: [
    ['gateio', 'getSpotCandles', (t) => [sec(t), quote, c, h, l, o, v, true], info],
    ['gateio', 'getFuturesCandles', (t) => ({ t: sec(t), c, h, l, o, v, sum: quote }), info],
    ['gateio', 'getFundingRates', (t) => ({ t: sec(t), r: rate }), info],
  ],
  kucoin: [
    ['kucoinSpot', 'getKlines', (t) => [sec(t), o, c, h, l, v, quote], data],
    ['kucoinPerp', 'getKlines', common, data],
    [
      'kucoinPerp',
      'get',
      (t) => ({ timepoint: t, fundingRate: rate }),
      data,
      'api/v1/contract/funding-rates',
    ],
  ],
  coinbase: [
    [
      'coinbaseSpot',
      'getPublicProductCandles',
      (t) => ({ ...cKraken(t), start: String(sec(t)) }),
      (candles) => ({ candles }),
    ],
    ['coinbasePerp', 'get', common, chart, '/api/v2/public/get_tradingview_chart_data'],
    [
      'coinbasePerp',
      'get',
      (t) => ({ timestamp: t, interest_1h: rate, interest_8h: '-0.01' }),
      info,
      '/api/v2/public/get_funding_rate_history',
    ],
  ],
  hyperliquid: [
    ['hyperliquid', 'getCandles', (t) => ({ t, o, h, l, c, v }), info],
    ['hyperliquid', 'getCandles', (t) => ({ t, o, h, l, c, v }), info],
    ['hyperliquid', 'getFundingHistory', (t) => ({ time: t, fundingRate: rate }), info],
  ],
  kraken: [
    [
      'krakenSpot',
      'getCandles',
      (t) => [sec(t), o, h, l, c, '2.1', v, 2],
      (rows) => ({ error: [], result: { XXBTZUSD: rows, last: sec(start) } }),
    ],
    ['krakenPerp', 'getCandles', cKraken, (candles) => ({ candles, more_candles: false })],
    [
      'krakenPerp',
      'getHistoricalFundingRates',
      (t) => ({ timestamp: new Date(t).toISOString(), fundingRate: '-0.1', relativeFundingRate: rate }),
      krakenFunding,
    ],
  ],
  htx: [
    ['htxSpot', 'getHistoricalCandles', cObject, data],
    ['htxPerp', 'getLinearSwapKlines', cObject, data],
    [
      'htxPerp',
      'getMultiAssetFundingRateHistory',
      (t) => ({ funding_time: String(t), funding_rate: rate }),
      data,
    ],
  ],
  binance: [
    ['binanceSpot', 'getKlines', (t) => [t, o, h, l, c, v, t + 59999, quote], info],
    ['binancePerp', 'getKlines', (t) => [t, o, h, l, c, v, t + 59999, quote], info],
    [
      'binancePerp',
      'getFundingRateHistory',
      (t) => ({ fundingTime: t, fundingRate: rate, markPrice: '2.0' }),
      info,
    ],
  ],
  bybit: [
    ['bybit', 'getKline', common, result],
    ['bybit', 'getKline', common, result],
    [
      'bybit',
      'getFundingRateHistory',
      (t) => ({ fundingRateTimestamp: String(t), fundingRate: rate }),
      result,
    ],
  ],
  okx: [
    ['okx', 'getHistoricCandles', okxCandle, info],
    ['okx', 'getHistoricCandles', okxCandle, info],
    [
      'okx',
      'getFundingRateHistory',
      (t) => ({ fundingTime: String(t), realizedRate: rate, fundingRate: '0.3' }),
      info,
    ],
  ],
  bitget: [
    ['bitget', 'getHistoryCandles', common, data],
    ['bitget', 'getHistoryCandles', common, data],
    [
      'bitget',
      'getHistoryFundingRate',
      (t) => ({ fundingRateTimestamp: String(t), fundingRate: rate }),
      (resultList) => ({ data: { resultList } }),
    ],
  ],
};
function nativeWindow(exchange, market, p, times, isFunding) {
  let lo, hi;
  switch (exchange) {
    case 'gateio':
      lo = p.from * 1000;
      hi = p.to * 1000;
      break;
    case 'kucoin':
      if (market === 'spot') {
        lo = p.startAt * 1000;
        hi = p.endAt * 1000;
      } else {
        lo = p.from;
        hi = p.to;
      }
      break;
    case 'coinbase':
      if (market === 'spot') {
        lo = Number(p.start) * 1000;
        hi = Number(p.end) * 1000;
      } else {
        lo = p.start_timestamp;
        hi = p.end_timestamp;
      }
      break;
    case 'htx':
      lo = isFunding ? p.start_time : p.from * 1000;
      hi = isFunding ? p.end_time : p.to * 1000;
      break;
    case 'kraken':
      if (isFunding) return times;
      lo = (market === 'spot' ? p.since : p.from) * 1000;
      hi = p.to === undefined ? Infinity : p.to * 1000;
      break;
    case 'okx':
      lo = Number(p.before) + 1;
      hi = Number(p.after) - 1;
      break;
    case 'bitget':
      if (isFunding) return times.toReversed().slice((p.cursor - 1) * p.limit, p.cursor * p.limit);
      lo = Number(p.startTime) + 1;
      hi = Number(p.endTime) - 1;
      break;
    default:
      lo = p.startTime ?? p.start;
      hi = p.endTime ?? p.end;
  }
  assert.ok(Number.isFinite(lo) && hi >= lo, 'SDK received valid range');
  let selected = times.filter((t) => t >= lo && t <= hi);
  if (exchange === 'binance' && isFunding) selected = selected.slice(0, p.limit);
  return selected.toReversed();
}
for (const exchange of exchanges) {
  for (const [index, kind] of ['spot', 'perp', 'funding'].entries()) {
    test(exchange + ' ' + kind + ' paginates SDK-shaped responses', async (t) => {
      const dir = await mkdtemp(join(tmpdir(), 'ohlcv-adapter-'));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const isFunding = kind === 'funding',
        market = isFunding ? 'perp' : kind;
      const symbol = symbols[exchange][market];
      const step = isFunding ? hour : 60000;
      const times = [0, 1, 2, 3].map((i) => start + i * step);
      const [client, method, raw, envelope, path] = venues[exchange][index];
      let calls = 0;
      const sdk = {
        [method]: async (...args) => {
          calls++;
          if (path) assert.equal(args[0], path);
          const p = args.at(-1);
          assert.equal(
            p.symbol ??
              p.contract ??
              p.currency_pair ??
              p.contract_code ??
              p.coin ??
              p.product_id ??
              p.instrument_name ??
              p.pair ??
              p.instId,
            symbol,
          );
          if (p.category)
            assert.equal(
              p.category,
              exchange === 'bybit'
                ? market === 'spot'
                  ? 'spot'
                  : 'linear'
                : market === 'spot'
                  ? 'SPOT'
                  : 'USDT-FUTURES',
            );
          if (exchange === 'kucoin' && kind === 'perp') assert.equal(p.granularity, 1);
          if (exchange === 'coinbase' && kind === 'perp') assert.equal(p.resolution, '1');
          const selected = nativeWindow(exchange, market, p, times, isFunding);
          // Some candle APIs repeat the previous window's boundary and return newest first.
          if (!isFunding && exchange !== 'kraken') selected.push(selected.at(-1) ?? start);
          return envelope(selected.map(raw));
        },
      };
      const adapter = createAdapters({ clients: { [client]: sdk } })[exchange];
      const options = {
        adapter,
        exchange,
        market,
        symbol,
        interval: '1m',
        start,
        end: start + 4 * step,
        pageLimit: 2,
        maxPages: 12,
        rateLimitMs: 0,
        out: join(dir, 'history.jsonl'),
      };
      const report = await (isFunding ? exportFundingRates : exportCandles)(options);
      assert.equal(report.complete, true);
      assert.ok(report.pages >= 2);
      assert.ok(calls >= (exchange === 'kraken' && isFunding ? 1 : 2));
      const rows = await readExport(options.out);
      assert.deepEqual(
        rows.map((r) => r.openTimeMs ?? r.fundingTimeMs),
        times,
      );
      for (const row of rows) {
        if (isFunding) assert.equal(row.fundingRate, rate);
        else assert.deepEqual([row.open, row.high, row.low, row.close, row.volume], [o, h, l, c, v]);
      }
    });
  }
}
test('lossless Axios parsing preserves numeric decimals and envelope types', () => {
  assert.deepEqual(
    parseWire('{"retCode":0,"price":0.00000001000000000000000007,"size":9007199254740993}'),
    { retCode: 0, price: '0.00000001000000000000000007', size: '9007199254740993' },
  );
});
test('Coinbase 4h aggregation uses complete UTC groups and exact decimal sums', async () => {
  for (const market of ['spot', 'perp']) {
    const times = [0, 1, 2, 3, 4, 6, 7].map((i) => start + i * hour);
    const clients = {
      coinbaseSpot: {
        getPublicProductCandles: async (p) => {
          assert.equal(p.granularity, 'ONE_HOUR');
          return { candles: times.map((t) => ({ ...cKraken(t), start: sec(t), volume: o })).reverse() };
        },
      },
      coinbasePerp: {
        get: async (path, p) => {
          assert.equal(p.resolution, '60');
          return chart(times.map((t) => [t, o, h, l, c, o, quote]));
        },
      },
    };
    const q = {
      exchange: 'coinbase',
      market,
      symbol: symbols.coinbase[market],
      interval: '4h',
      start,
      end: start + 8 * hour,
      page: 1,
      limit: 10,
    };
    const result = await createAdapters({ clients }).coinbase.candles(q);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].volume, '4.000000000000000004');
  }
});

test('real SDKs build only the expected public request and retain wire precision', async (t) => {
  const axios = (await import('axios')).default;
  const { createRequire } = await import('node:module');
  const cjsAxios = createRequire(import.meta.url)('axios');
  const paths = {
    gateio: ['/spot/candlesticks', '/futures/usdt/candlesticks', '/futures/usdt/funding_rate'],
    kucoin: ['/api/v1/market/candles', '/api/v1/kline/query', '/api/v1/contract/funding-rates'],
    coinbase: [
      '/api/v3/brokerage/market/products/BTC-USD/candles',
      '/api/v2/public/get_tradingview_chart_data',
      '/api/v2/public/get_funding_rate_history',
    ],
    hyperliquid: ['/info', '/info', '/info'],
    kraken: [
      '/0/public/OHLC',
      '/api/charts/v1/trade/PF_XBTUSD/1m',
      '/derivatives/api/v3/historical-funding-rates',
    ],
    htx: [
      '/market/history/candles',
      '/linear-swap-ex/market/history/kline',
      '/v5/market/funding_rate_history',
    ],
    binance: ['/api/v3/klines', '/fapi/v1/klines', '/fapi/v1/fundingRate'],
    bybit: ['/v5/market/kline', '/v5/market/kline', '/v5/market/funding/history'],
    okx: [
      '/api/v5/market/history-candles',
      '/api/v5/market/history-candles',
      '/api/v5/public/funding-rate-history',
    ],
    bitget: [
      '/api/v3/market/history-candles',
      '/api/v3/market/history-candles',
      '/api/v3/market/history-fund-rate',
    ],
  };
  for (const sdk of [axios, cjsAxios]) {
    const saved = sdk.defaults.adapter;
    t.after(() => {
      sdk.defaults.adapter = saved;
    });
  }
  for (const exchange of exchanges) {
    for (const [index, kind] of ['spot', 'perp', 'funding'].entries()) {
      const [, , raw, envelope] = venues[exchange][index];
      const symbol = symbols[exchange][kind === 'spot' ? 'spot' : 'perp'];
      let calls = 0;
      const intercept = async (config) => {
        calls++;
        const url = new URL(config.url, config.baseURL);
        assert.ok(url.pathname.endsWith(paths[exchange][index]), exchange + ' ' + url.pathname);
        assert.doesNotMatch(JSON.stringify(config.headers), /api[-_]?(?:key|sign)|authorization/i);
        if (exchange === 'hyperliquid') {
          assert.equal(config.method, 'post');
          const body = JSON.parse(config.data);
          assert.equal(body.type, kind === 'funding' ? 'fundingHistory' : 'candleSnapshot');
        } else assert.equal(config.method, 'get');
        let wire = envelope([raw(start)]);
        if (exchange === 'coinbase' && kind !== 'spot') wire = { result: wire, jsonrpc: '2.0', id: 1 };
        if (exchange === 'okx') wire = { code: '0', msg: '', data: wire };
        const body = JSON.stringify(wire).replaceAll(JSON.stringify(o), o);
        return { config, status: 200, statusText: 'OK', headers: {}, data: body };
      };
      axios.defaults.adapter = cjsAxios.defaults.adapter = intercept;
      const adapter = createAdapters()[exchange];
      const q = { exchange, symbol, start, end: start + 60000, limit: 1, page: 1 };
      const response =
        kind === 'funding'
          ? await adapter.funding(q)
          : await adapter.candles({ ...q, market: kind, interval: '1m' });
      assert.equal(calls, 1, exchange + ' ' + kind);
      assert.equal(response.rows.length, 1);
      assert.equal(
        kind === 'funding' ? response.rows[0].fundingRate : response.rows[0].open,
        kind === 'funding' ? rate : o,
      );
    }
  }
});

test('second-based page bounds exclude the preceding second at millisecond offsets', async () => {
  const calls = [];
  const adapter = createAdapters({
    clients: {
      gateio: {
        getFundingRates: async (p) => {
          calls.push(p);
          return [{ t: (start + hour) / 1000, r: rate }];
        },
      },
    },
  }).gateio;
  const q = {
    exchange: 'gateio',
    symbol: 'BTC_USDT',
    start: start + 1,
    end: start + hour + 1,
    limit: 1,
    page: 1,
  };
  assert.equal((await adapter.funding(q)).rows[0].fundingTimeMs, start + hour);
  assert.deepEqual([calls[0].from, calls[0].to], [start / 1000 + 1, (start + hour) / 1000]);
  assert.deepEqual(await adapter.funding({ ...q, end: start + 100 }), {
    rows: [],
    nextStart: start + 100,
  });
  assert.equal(calls.length, 1);
});
