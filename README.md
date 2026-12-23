# ohlcv-funding-exporter

## Install from GitHub

Use Node.js 20 or later. GitHub is the installation source for v0.1.0 while npm publishing is rate-limited.

```sh
git clone https://github.com/LostInSpacexoxo/ohlcv-funding-exporter.git
cd ohlcv-funding-exporter
npm install
node dist/cli.js --help
```

To install the CLI and typed ESM library in another project, run

```sh
npm install git+https://github.com/LostInSpacexoxo/ohlcv-funding-exporter.git
npx ohlcv-funding-exporter --help
```

Export historical spot and linear perpetual candles and perpetual funding rates to CSV, JSONL or SQLite. The exporter uses the Siebly SDKs because their consistent exchange wrappers, typed models and public REST helpers are easy to use. It reads public market data without credentials. SQLite runs through sql.js WebAssembly and produces ordinary SQLite database files.

## Try the offline fixture

Run these commands from the clone. The bundled sample covers all ten exchanges on January 1, 2025 UTC. Binance spot deliberately omits the 00:02 candle. The output below was captured from the CLI.

```sh
node dist/cli.js candles --exchange binance --market spot --symbol BTCUSDT --interval 1m \
  --start 2025-01-01 --end 2025-01-02 --fixture fixtures/history.json --out candles.csv
```

```json
{"pages":1,"complete":true,"rows":3,"firstTimeMs":1735689600000,"lastTimeMs":1735689780000,"duplicates":0,"outOfOrder":0,"gaps":[{"series":"[\"binance\",\"spot\",\"BTCUSDT\",\"1m\"]","firstMissingMs":1735689720000,"lastMissingMs":1735689720000,"count":1}]}
```

```sh
node dist/cli.js funding --exchange binance --symbol BTCUSDT \
  --start 2025-01-01 --end 2025-01-02 --fixture fixtures/history.json --out funding.db
```

```json
{"pages":1,"complete":true,"rows":3,"firstTimeMs":1735689600000,"lastTimeMs":1735747200000,"duplicates":0,"outOfOrder":0,"gaps":[]}
```

```sh
node dist/cli.js verify --in candles.csv
```

```text
Rows          3
First (UTC)   2025-01-01T00:00:00.000Z
Last (UTC)    2025-01-01T00:03:00.000Z
Duplicates    0
Out of order  0
Gap ranges    1
["binance","spot","BTCUSDT","1m"]  2025-01-01T00:02:00.000Z .. 2025-01-01T00:02:00.000Z  (1 missing)
```

```sh
node dist/cli.js exchanges
```

```text
Exchange     Spot             Perp                 Intervals
gateio       BTC_USDT         BTC_USDT             1m,5m,15m,1h,4h,1d
kucoin       BTC-USDT         XBTUSDTM             1m,5m,15m,1h,4h,1d
coinbase     BTC-USD          BTC_USDC-PERPETUAL   1m,5m,15m,1h,4h,1d
hyperliquid  @107             BTC                  1m,5m,15m,1h,4h,1d
kraken       XBTUSD           PF_XBTUSD            1m,5m,15m,1h,4h,1d
htx          btcusdt          BTC-USDT             1m,5m,15m,1h,4h,1d
binance      BTCUSDT          BTCUSDT              1m,5m,15m,1h,4h,1d
bybit        BTCUSDT          BTCUSDT              1m,5m,15m,1h,4h,1d
okx          BTC-USDT         BTC-USDT-SWAP        1m,5m,15m,1h,4h,1d
bitget       BTCUSDT          BTCUSDT              1m,5m,15m,1h,4h,1d
```

## Venues and native symbols

| Exchange | Spot example | Linear perpetual example | Settlement | Pinned SDK on npm | Source |
|---|---|---|---|---|---|
| Gate.io | BTC_USDT | BTC_USDT | USDT | [gateio-api 1.8.0](https://www.npmjs.com/package/gateio-api/v/1.8.0) | [GitHub](https://github.com/sieblyio/gateio-api) |
| KuCoin | BTC-USDT | XBTUSDTM | USDT | [kucoin-api 2.8.0](https://www.npmjs.com/package/kucoin-api/v/2.8.0) | [GitHub](https://github.com/sieblyio/kucoin-api) |
| Coinbase Advanced Trade / Global | BTC-USD | BTC_USDC-PERPETUAL | USDC | [coinbase-api 1.5.0](https://www.npmjs.com/package/coinbase-api/v/1.5.0) | [GitHub](https://github.com/sieblyio/coinbase-api) |
| Hyperliquid | @107 | BTC | USDC | [@siebly/hyperliquid-api 1.1.0](https://www.npmjs.com/package/@siebly/hyperliquid-api/v/1.1.0) | [GitHub](https://github.com/sieblyio/hyperliquid-api) |
| Kraken | XBTUSD | PF_XBTUSD | USD | [@siebly/kraken-api 1.3.0](https://www.npmjs.com/package/@siebly/kraken-api/v/1.3.0) | [GitHub](https://github.com/sieblyio/kraken-api) |
| HTX | btcusdt | BTC-USDT | USDT | [@siebly/htx-api 1.2.0](https://www.npmjs.com/package/@siebly/htx-api/v/1.2.0) | [GitHub](https://github.com/sieblyio/htx-api) |
| Binance | BTCUSDT | BTCUSDT | USDT | [binance 3.8.0](https://www.npmjs.com/package/binance/v/3.8.0) | [GitHub](https://github.com/sieblyio/binance) |
| Bybit | BTCUSDT | BTCUSDT | USDT | [bybit-api 4.10.1](https://www.npmjs.com/package/bybit-api/v/4.10.1) | [GitHub](https://github.com/sieblyio/bybit-api) |
| OKX | BTC-USDT | BTC-USDT-SWAP | USDT | [okx-api 3.3.1](https://www.npmjs.com/package/okx-api/v/3.3.1) | [GitHub](https://github.com/sieblyio/okx-api) |
| Bitget | BTCUSDT | BTCUSDT | USDT | [bitget-api 3.4.0](https://www.npmjs.com/package/bitget-api/v/3.4.0) | [GitHub](https://github.com/sieblyio/bitget-api) |

## Export public history

Omit `--fixture` to read the venue. Supply the venue’s native symbol. Each time bound accepts a UTC date, an ISO timestamp with an explicit time zone, or epoch milliseconds. The start is inclusive and the end exclusive. Candle bounds apply to open time. For stable historical exports, choose an end at or before the latest closed candle.

```sh
node dist/cli.js candles --exchange okx --market perp --symbol BTC-USDT-SWAP --interval 1h \
  --start 2025-01-01T00:00:00Z --end 2025-01-02T00:00:00Z --format jsonl --out hourly.jsonl
```

| Option | Behavior |
|---|---|
| `--page-limit N` | Target observations per page. Defaults to 200 and clamps to the endpoint limit. Time-window APIs may return fewer rows. |
| `--max-pages N` | Stop after N logical pages in this invocation. The default scans to the end of the range. |
| `--rate-limit-ms N` | Wait between pages, 100 ms by default. |
| `--max-retries N` / `--base-backoff-ms N` | Retry transient network errors, HTTP 429 and 5xx up to three times by default. Exponential backoff starts with a 250 ms base and jitter. A longer Retry-After takes precedence. |
| `--format` / `--out` | Set csv, jsonl or sqlite explicitly, or infer it from the output extension. Both .sqlite and .db select SQLite. |
| `--resume` | Continue from the committed cursor for the same output, series and start. Keep the start fixed when extending the end. |
| `--checkpoint PATH` | Override the default flat-file sidecar, OUT.checkpoint.json. SQLite uses its export_checkpoints table. |

Each saved page is merged by primary key. Replaying a range refreshes matching rows. Text output is sorted by timestamp, and SQLite readers can use `ORDER BY openTimeMs` or `ORDER BY fundingTimeMs`. A file lock excludes concurrent exporters writing the same destination. A flat-file checkpoint advances after the data file has been atomically replaced. An interruption between the two writes can replay the last page safely. Keep the sidecar with its corresponding data file.

The export summary covers records in the requested series and time range already on disk. `complete: false` means the page budget stopped the scan. A completed scan can contain gaps. The sinks keep the destination in memory and atomically replace it after each page. Partition large archives by symbol or time range to bound memory and write costs.

## Record layout and verification

- **Candles** use the key `(exchange, market, symbol, interval, openTimeMs)`. Fields include `openTimeIso`, `open`, `high`, `low`, `close`, `volume` and optional `quoteVolume`. Volume follows the venue's reported instrument unit, which may be contracts for derivatives.
- **Funding** uses the key `(exchange, symbol, fundingTimeMs)`. Fields include `fundingTimeIso`, `fundingRate`, optional `fundingIntervalHours` and optional `markPrice`. Rates are fractions. Prices, rates and volumes retain their decimal text, including numeric JSON values parsed from SDK responses.
- **SQLite** stores both series types in `candles` and `funding_rates`. Both have composite primary keys. A CSV holds one record layout. JSONL can contain multiple series of either type.

```sh
node dist/cli.js verify --in funding.db --format json --funding-interval-hours 8
```

Verification reads CSV and JSONL in file order and SQLite in timestamp order. It counts repeated keys and adjacent time inversions per series, then finds missing ranges between distinct observations. Funding cadence comes from the explicit override, the preceding row's interval, or the most frequent observed spacing rounded to minutes. Set the override when sparse data makes the cadence ambiguous. For a file without a recognized extension, pass `--input-format csv|jsonl|sqlite`.

## History limits

- Kraken spot serves up to the latest 720 candles. Kraken derivatives returns funding history as a single snapshot, which the adapter pages locally. [Kraken spot OHLC](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/) · [Kraken funding history](https://docs.kraken.com/api/docs/futures-api/trading/historical-funding-rates)
- Hyperliquid retains the latest 5,000 candles per interval. Use native coin IDs for spot markets. [Hyperliquid candle snapshot](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint)
- Coinbase Global chart and funding requests use the public GET helper. Four-hour Coinbase bars combine four consecutive hourly candles aligned to UTC. Incomplete groups are omitted.
- KuCoin funding uses the SDK's public GET helper for its historical funding route. [KuCoin public funding history](https://www.kucoin.com/docs-new/rest/futures-trading/funding-fees/get-public-funding-history)
- Bitget funding scans newest-first through numbered pages. Resume preserves the page size during an interrupted scan. Available depth depends on that size and the venue's 100-page limit. [Bitget funding history](https://www.bitget.com/legacy-docs/uta/public/Get-History-Funding-Rate)

## ESM library

```js
import { exportCandles, fixtureAdapter, verifyExport } from 'ohlcv-funding-exporter';

const report = await exportCandles({
  adapter: await fixtureAdapter(),
  exchange: 'binance', market: 'spot', symbol: 'BTCUSDT', interval: '1m',
  start: '2025-01-01', end: '2025-01-02', out: 'history.sqlite', resume: true
});
console.log(report.rows, (await verifyExport('history.sqlite')).gaps);
```

Use `exportFundingRates` with the same range and output options. `createAdapters({ clients })` accepts injected SDK clients, for example `createAdapters({ clients: { binanceSpot: mockMainClient } }).binance`. The library also exports `exchanges`, `intervals`, `checkCandleGaps`, `checkFundingGaps`, `readExport`, `detectFormat` and `openSink`. Close a manually opened sink in a `finally` block.

## Development

```sh
npm run typecheck
npm run build
npm test
npm run verify:package
```

The test suite blocks TCP and exercises fixtures, injected clients, the pinned SDKs' request builders, sinks, resume and CLI subprocesses. Package verification installs a tarball and the local Git commit into temporary consumer projects. The opt-in `npm run test:live` smoke check contacts public venues with an empty credential environment and a one-page budget per series.

[MIT license](LICENSE)
