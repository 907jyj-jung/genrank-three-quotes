import { describe, expect, it, vi } from 'vitest';
import { CALL_PLAN, HISTORY_BACKFILL_CALLS, MAX_PLANNED_CALLS, MONTHLY_CAP, WEEKLY_CAP, monthlyBudget } from '../src/lib/budget';
import { BudgetExceededError, createGenRankClient } from '../scripts/genrank';

function harness(responses: Response[], cap = WEEKLY_CAP) {
  let now = 0;
  const times: number[] = [];
  const fakeFetch = vi.fn<typeof fetch>(async () => {
    times.push(now);
    const response = responses.shift();
    if (!response) throw new Error('Unexpected fake request');
    return response;
  });
  const sleep = vi.fn(async (ms: number) => { now += ms; });
  const client = createGenRankClient({ apiKey: 'fake-test-key', fetch: fakeFetch, now: () => now, sleep, cap });
  return { client, fakeFetch, sleep, times };
}

const ok = () => Response.json({});

describe('GenRank request client', () => {
  it('forces Korean and sends Bearer only in the request header', async () => {
    const { client, fakeFetch } = harness([ok()]);
    await client.request('/regions?language=ja', { language: 'en' });
    const [url, request] = fakeFetch.mock.calls[0];
    expect(new URL(String(url)).searchParams.getAll('language')).toEqual(['ko']);
    expect(new Headers(request?.headers).get('Authorization')).toBe('Bearer fake-test-key');
    expect(request?.redirect).toBe('manual');
    expect(String(url)).not.toContain('fake-test-key');
  });

  it('counts 304, reconciles results, and blocks a batch before fetch', async () => {
    const { client, fakeFetch } = harness([
      new Response(null, { status: 304 }),
      Response.json({ results: [{}, {}], missing: ['c'] }),
      Response.json({ results: [] }),
    ], 5);
    expect(await client.request('/regions', {}, { etag: '"sample"' })).toEqual({ status: 'not-modified' });
    expect(new Headers(fakeFetch.mock.calls[0][1]?.headers).get('If-None-Match')).toBe('"sample"');
    expect(client.used).toBe(1);
    await client.request('/questions/results', { slugs: 'a,b,c' });
    expect(client.used).toBe(3);
    await expect(client.request('/questions/results', { slugs: 'a,b,c' })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    await client.request('/questions/results', { slugs: 'a,b' });
    expect(client.used).toBe(4);
  });

  it('reserves in-flight batches and spaces requests at eight per minute', async () => {
    const batch = harness([Response.json({ results: [{}, {}] })], 4);
    const first = batch.client.request('/questions/results', { slugs: 'a,b,c' });
    await expect(batch.client.request('/questions/results', { slugs: 'd,e' })).rejects.toBeInstanceOf(BudgetExceededError);
    await first;
    expect(batch.client.remaining).toBe(2);
    const timed = harness(Array.from({ length: 10 }, ok));
    await Promise.all(Array.from({ length: 10 }, () => timed.client.request('/regions')));
    expect(timed.times).toEqual(Array.from({ length: 10 }, (_, index) => 7_500 * index));
  });

  it('waits for Retry-After on rate limiting and temporary unavailability', async () => {
    const { client, sleep, times } = harness([
      Response.json({ error: { code: 'RATE_LIMITED' } }, { status: 429, headers: { 'Retry-After': '10' } }),
      new Response('', { status: 503, headers: { 'Retry-After': new Date(22_000).toUTCString() } }),
      ok(),
    ]);
    await client.request('/regions');
    expect(times).toEqual([0, 10_000, 22_000]);
    expect(sleep.mock.calls).toEqual([[10_000], [12_000]]);
    expect(client.used).toBe(3);
  });

  it('counts batch retry errors, limits retries and rechecks the reservation', async () => {
    const unavailable = () => new Response('', { status: 503, headers: { 'Retry-After': '0' } });
    const exhausted = harness([unavailable(), unavailable(), unavailable(), ok()]);
    await expect(exhausted.client.request('/regions')).rejects.toMatchObject({ status: 503 });
    expect(exhausted.client.used).toBe(3);
    expect(exhausted.fakeFetch).toHaveBeenCalledTimes(3);
    const limited = harness([unavailable(), ok()], 3);
    await expect(limited.client.request('/questions/results', { slugs: 'a,b,c' })).rejects.toBeInstanceOf(BudgetExceededError);
    expect(limited.client.used).toBe(1);
    expect(limited.fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('stops immediately for stale or depleted quota and omits raw error data', async () => {
    const payload = { error: { code: 'QUOTA_EXCEEDED', message: 'Authorization: Bearer fake-test-key' } };
    const quota = harness([Response.json(payload, { status: 429 }), ok()]);
    await expect(quota.client.request('/regions')).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED', message: 'GenRank 요청 실패 (QUOTA_EXCEEDED, HTTP 429).',
    });
    await expect(quota.client.request('/regions')).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    expect(quota.fakeFetch).toHaveBeenCalledTimes(1);
    const stale = harness([Response.json({}, { headers: { 'X-GenRank-Stale': '1' } }), ok()]);
    await expect(stale.client.request('/regions')).rejects.toMatchObject({ code: 'STALE' });
    expect(stale.client.used).toBe(1);
    expect(stale.fakeFetch).toHaveBeenCalledTimes(1);
  });

  it('exposes redirects and gone without another request', async () => {
    const { client, fakeFetch } = harness([
      Response.json({ redirected_to: 'new-id' }, { status: 301, headers: { Location: 'https://example.org/' } }),
      new Response(null, { status: 410 }),
    ]);
    expect(await client.request('/entities/old-id')).toEqual({ status: 'redirect', redirectedTo: 'new-id' });
    expect(await client.request('/entities/gone-id')).toEqual({ status: 'gone' });
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect(client.used).toBe(2);
  });

  it('keeps the planned and maximum costs inside the weekly and monthly limits', () => {
    const { targetDetails, maxDetails, ...base } = CALL_PLAN;
    const subtotal = Object.values(base).reduce((sum, count) => sum + count, 0);
    expect(subtotal + targetDetails).toBe(48);
    expect(subtotal + maxDetails).toBe(50);
    expect(WEEKLY_CAP).toBe(60);
    expect(MAX_PLANNED_CALLS + HISTORY_BACKFILL_CALLS).toBe(58);
    expect(MAX_PLANNED_CALLS + HISTORY_BACKFILL_CALLS).toBeLessThanOrEqual(WEEKLY_CAP);
    expect(MONTHLY_CAP).toBe(400);
    expect(monthlyBudget()).toEqual({ estimated: 258, fiveWeeks: 300, withinCap: true });
    expect(monthlyBudget(80)).toEqual({ estimated: 344, fiveWeeks: 400, withinCap: true });
    expect(monthlyBudget(81).withinCap).toBe(false);
  });
});
