import { setTimeout as sleep } from 'node:timers/promises';
import { integer } from './model.js';
export interface RetryOptions {
  maxRetries?: number;
  baseBackoffMs?: number;
}
type HttpError = {
  status?: number;
  statusCode?: number;
  code?: string | number;
  httpStatus?: number;
  message?: string;
  cause?: HttpError;
  headers?: Record<string, string>;
  response?: { status: number; headers?: Record<string, string> };
};
const networkErrors = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);
export async function withBackoff<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {},
  wait: (ms: number) => Promise<unknown> = sleep,
): Promise<T> {
  const max = integer(options.maxRetries ?? 3, 'maxRetries');
  const base = integer(options.baseBackoffMs ?? 250, 'baseBackoffMs');
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const e = (error ?? {}) as HttpError;
      const status = Number(e.response?.status ?? e.status ?? e.statusCode ?? e.httpStatus ?? e.code);
      const transient =
        status === 429 ||
        (status >= 500 && status <= 599) ||
        networkErrors.has(String(e.code)) ||
        networkErrors.has(String(e.cause?.code)) ||
        e.message === 'fetch failed';
      if (attempt >= max || !transient) throw error;
      const headers = e.response?.headers ?? e.cause?.response?.headers ?? e.headers ?? {};
      const raw = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')?.[1];
      const retryAfter =
        raw == null ? 0 : /^\d+(\.\d+)?$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - Date.now();
      const jitter = Math.min(60_000, base * 2 ** Math.min(attempt, 30)) * (0.5 + Math.random() / 2);
      let delay = Math.ceil(Math.max(jitter, retryAfter || 0));
      // Node timers truncate larger delays to 1ms.
      while (delay > 2_147_483_647) {
        await wait(2_147_483_647);
        delay -= 2_147_483_647;
      }
      await wait(delay);
    }
  }
}
