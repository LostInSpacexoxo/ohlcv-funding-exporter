// Re-exec with an allowlisted environment before loading any SDK.
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv[2] !== 'public-worker') {
  const env = Object.fromEntries(
    ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'public-worker'], {
    env,
    stdio: 'inherit',
  });
  process.exit(child.status ?? 1);
}
const { exchanges, symbols, exportCandles, exportFundingRates } = await import('../dist/index.js');
const dir = await mkdtemp(join(tmpdir(), 'ohlcv-live-'));
const end = Math.floor(Date.now() / 60_000) * 60_000;
try {
  for (const exchange of exchanges) {
    for (const kind of ['spot', 'perp', 'funding']) {
      const symbol = symbols[exchange][kind === 'spot' ? 'spot' : 'perp'];
      const options = {
        exchange,
        symbol,
        end,
        out: join(dir, exchange + '-' + kind + '.jsonl'),
        pageLimit: 10,
        maxPages: 1,
        maxRetries: 0,
        rateLimitMs: 0,
      };
      try {
        const report =
          kind === 'funding'
            ? await exportFundingRates({ ...options, start: end - 10 * 3_600_000 })
            : await exportCandles({
                ...options,
                market: kind,
                interval: '1m',
                start: end - 10 * 60_000,
              });
        console.log(exchange, kind, symbol, report.rows, 'rows');
        if (!report.rows) process.exitCode = 1;
      } catch (e) {
        console.error(
          exchange,
          kind,
          symbol,
          e.response?.status ?? e.status ?? '',
          e.message ?? 'request failed',
        );
        process.exitCode = 1;
      }
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
