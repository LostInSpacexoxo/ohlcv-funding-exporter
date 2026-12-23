# Historical market-data exporter v0.1.0

## Goal
Export keyless spot and linear perpetual candles and perpetual funding histories from the ten pinned Siebly SDKs through a typed Node 20+ ESM library and CLI.

## Decisions
- Use native exchange symbols and decimal strings. Interpret request ranges as half-open UTC millisecond ranges [start, end).
- Bound requests by venue limits and paginate chronologically to support durable forward progress. Report venue history limits and missing observations honestly.
- Commit progress only after the corresponding rows are durable. Merge by stream and timestamp. Store SQLite data and checkpoints in one sql.js database, and use atomic replacement for flat files and their checkpoint.
- Use SDK-shaped injected clients and bundled data for repeatable offline verification. Reserve the opt-in live script for an operator with authorization to access the venues.

## Acceptance criteria
- All ten adapters handle both markets and funding using public endpoints. Coinbase Global chart requests use GET.
- CLI exports, verifies, resumes and lists venues. Each format round-trips optional fields and exact string decimals. Audits distinguish streams, missing ranges, duplicates and ordering.
- Transient failures retry within configured limits and honor Retry-After. Interrupted and page-limited exports can resume.
- Git and tarball installations expose the compiled CLI and typed ESM API. README examples include captured fixture output.

## Test plan
Inspect pinned SDK request/response definitions. Exercise all thirty adapter paths with paginated mocks, gap and retry edge cases, sinks, resume, fixture CLI and package consumers. Run typecheck, build, offline test and package verification. Keep the live smoke script bounded to one page per series and do not execute it during this build.

## SDK-specific decisions
- Page Bitget funding newest-first using its numeric cursor and persist the cursor and page size. Kraken returns funding as one snapshot, which the adapter slices locally.
- Aggregate complete sets of four hourly Coinbase candles on UTC boundaries. Read numeric JSON lexemes before SDK response normalization and use exact decimal sums.
- Use public SDK GET for KuCoin funding and Coinbase Global charts and funding. Use the HTX historical spot candle route for bounded requests.
- Verify funding gaps with an explicit interval, a row's reported cadence, or the most frequent observed spacing. Audit adjacent observations within each series.
