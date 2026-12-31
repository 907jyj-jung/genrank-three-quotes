import { WEEKLY_CAP } from '../src/lib/budget';

const API = 'https://www.genrank.com/api/v2';
const MIN_INTERVAL = 7_500;
const MAX_RETRIES = 2;

export class BudgetExceededError extends Error {
  constructor() {
    super('GenRank 주간 호출 예산을 초과했습니다.');
    this.name = 'BudgetExceededError';
  }
}

export class GenRankError extends Error {
  constructor(public readonly status: number, public readonly code: 'STALE' | 'QUOTA_EXCEEDED' | 'HTTP' | 'NETWORK' | 'INVALID_RESPONSE') {
    super(`GenRank 요청 실패 (${code}, HTTP ${status}).`);
    this.name = 'GenRankError';
  }
}

export type GenRankResponse =
  | { status: 'ok'; data: unknown }
  | { status: 'redirect'; redirectedTo: string }
  | { status: 'gone' }
  | { status: 'not-modified' };

type ClientOptions = {
  apiKey: string;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  cap?: number;
  maxRetries?: number;
};

class RequestBlockedError extends Error {
  constructor(readonly reason: unknown) {
    super('request blocked before sending');
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function retryDelay(header: string | null, now: number): number {
  if (!header?.trim()) return MIN_INTERVAL;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - now) : MIN_INTERVAL;
}

export function createGenRankClient({
  apiKey,
  fetch: fetchFn = globalThis.fetch,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  cap = WEEKLY_CAP,
  maxRetries = MAX_RETRIES,
}: ClientOptions) {
  const limit = Math.min(cap, WEEKLY_CAP);
  let used = 0;
  let reserved = 0;
  let lastStart = -Infinity;
  let requestQueue = Promise.resolve();
  let stopped: GenRankError | undefined;

  async function fetchAtInterval(url: URL, headers: Headers, beforeSend?: () => void): Promise<Response> {
    let response: Promise<Response> | undefined;
    const start = requestQueue.then(async () => {
      const delay = lastStart + MIN_INTERVAL - now();
      if (delay > 0) await sleep(delay);
      if (stopped) throw stopped;
      try {
        beforeSend?.();
      } catch (error) {
        throw new RequestBlockedError(error);
      }
      lastStart = now();
      response = fetchFn(url, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
      });
    });
    requestQueue = start.catch(() => {});
    await start;
    return response!;
  }

  async function request(
    path: string,
    params: Record<string, string | number> = {},
    options: { etag?: string; beforeSend?: () => void } = {},
  ): Promise<GenRankResponse> {
    const url = new URL(API + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    url.searchParams.set('language', 'ko');
    const headers = new Headers({ Authorization: `Bearer ${apiKey}`, Accept: 'application/json' });
    if (options.etag) headers.set('If-None-Match', options.etag);

    const batch = url.pathname === '/api/v2/questions/results';
    const estimate = batch ? Math.max(1, url.searchParams.get('slugs')?.split(',').filter(Boolean).length ?? 0) : 1;
    for (let attempt = 0; ; attempt++) {
      if (stopped) throw stopped;
      if (used + reserved + estimate > limit) throw new BudgetExceededError();
      reserved += estimate;
      let cost = 1;
      let delay: number;
      try {
        let response: Response;
        try {
          response = await fetchAtInterval(url, headers, options.beforeSend);
        } catch (error) {
          if (error instanceof RequestBlockedError) {
            cost = 0;
            throw error.reason;
          }
          if (stopped && error === stopped) {
            cost = 0;
            throw stopped;
          }
          throw new GenRankError(0, 'NETWORK');
        }

        if (response.headers.has('X-GenRank-Stale')) {
          stopped = new GenRankError(response.status, 'STALE');
          if (batch && response.ok) {
            const stale = record(await response.json().catch(() => undefined));
            cost = Array.isArray(stale.results) ? Math.max(1, stale.results.length) : estimate;
          }
          throw stopped;
        }
        if (response.status === 304) return { status: 'not-modified' };
        if (response.status === 410) return { status: 'gone' };

        const payload: unknown = await response.json().catch(() => undefined);
        const body = record(payload);
        if (batch && Array.isArray(body.results)) cost = Math.max(1, body.results.length);
        if (used + reserved - estimate + cost > limit) throw new BudgetExceededError();
        const code = record(body.error).code ?? body.code ?? body.error;
        if (code === 'QUOTA_EXCEEDED') {
          stopped = new GenRankError(response.status, 'QUOTA_EXCEEDED');
          throw stopped;
        }

        if (response.status === 301) {
          const target = body.redirected_to ?? record(body.error).redirected_to ?? record(body.entity).redirected_to;
          const redirectedTo = typeof target === 'string' ? target : record(target).id;
          if (typeof redirectedTo === 'string' && redirectedTo.length > 0) return { status: 'redirect', redirectedTo };
          throw new GenRankError(301, 'INVALID_RESPONSE');
        }
        if (response.ok) {
          if (payload === undefined || (batch && !Array.isArray(body.results))) {
            if (batch) cost = estimate;
            throw new GenRankError(response.status, 'INVALID_RESPONSE');
          }
          return { status: 'ok', data: payload };
        }

        const retryable = response.status === 503 || (response.status === 429 && code === 'RATE_LIMITED');
        if (!retryable || attempt >= maxRetries) throw new GenRankError(response.status, 'HTTP');
        delay = retryDelay(response.headers.get('Retry-After'), now());
      } finally {
        reserved -= estimate;
        used += cost;
      }
      if (delay > 0) await sleep(delay);
    }
  }

  return {
    request,
    get used() { return used; },
    get remaining() { return Math.max(0, limit - used - reserved); },
  };
}

export type GenRankClient = ReturnType<typeof createGenRankClient>;
