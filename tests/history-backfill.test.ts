import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import conditions from '../data/conditions.json';
import { collectHistory } from '../scripts/collect-history';
import { createGenRankClient } from '../scripts/genrank';
import { readUsage } from '../scripts/usage';
import { HISTORY_BACKFILL_CALLS } from '../src/lib/budget';

const dirs: string[] = [];
const backfillDate = '2027-01-05T10:17:00+09:00';
const week1 = '2026-12-20';
const week2 = '2026-12-27';
const week3 = '2027-01-03';
const points = [
  { week_start: week3, entity_id: 'a', mentioned: true, rank: 3 },
  { week_start: week1, entity_id: 'a', mentioned: false, rank: null },
  { week_start: week1, entity_id: 'a', mentioned: true, rank: 2 },
  { week_start: week1, entity_id: 'b', mentioned: true, rank: 1 },
  { week_start: week2, entity_id: 'b', mentioned: true, rank: 1 },
  { week_start: week2, entity_id: 'b', mentioned: false, rank: null },
  { week_start: week2, entity_id: 'never', mentioned: false, rank: null },
];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setup(calls = 50) {
  const dataDir = await mkdtemp(join(tmpdir(), 'genrank-backfill-'));
  dirs.push(dataDir);
  const usagePath = join(dataDir, 'usage.json');
  await writeFile(usagePath, JSON.stringify({
    weeks: { '2027-W01': { calls, runs: 1, updatedAt: '2027-01-04T00:00:00Z' } },
  }));
  const fakeFetch = vi.fn<typeof fetch>(async (request) => new URL(String(request)).pathname.includes('/categories/')
    ? Response.json({ weeks: [{ week_start: week2, rank: 1 }, { week_start: week1 }, { week_start: week3 }] })
    : Response.json({ points }));
  let time = 0;
  const client = createGenRankClient({
    apiKey: 'fake-test-key', fetch: fakeFetch, cap: HISTORY_BACKFILL_CALLS, maxRetries: 0,
    now: () => time, sleep: async (ms) => { time += ms; },
  });
  const report = vi.fn();
  const options = (date = backfillDate) => ({ dataDir, client, report, now: () => new Date(date) });
  return {
    fakeFetch, options, report, usagePath,
    outputPath: join(dataDir, 'weekly-history.json'),
    attemptPath: join(dataDir, 'history-backfill-attempt.json'),
  };
}

describe('one-time history backfill', () => {
  it.each(['2026-12-31T10:17:00+09:00', '2027-01-06T00:00:00+09:00'])('skips on %s', async (date) => {
    const { fakeFetch, options, outputPath, report } = await setup();
    expect(await collectHistory(options(date))).toBe('skipped');
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.stringContaining('건너뜀'));
    await expect(readFile(outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('makes eight calls on January 5 KST, stores only the summary, and skips a second run', async () => {
    const { fakeFetch, options, usagePath, outputPath, attemptPath } = await setup();
    const onReserve = vi.fn(async () => {
      expect(fakeFetch).not.toHaveBeenCalled();
      expect((await readUsage(usagePath)).weeks['2027-W01'].calls).toBe(58);
      expect(JSON.parse(await readFile(attemptPath, 'utf8'))).toEqual({
        schemaVersion: 1, attemptedAt: '2027-01-04T15:00:00.000Z',
      });
    });
    expect(await collectHistory({ ...options('2027-01-04T15:00:00Z'), onReserve })).toBe('written');
    expect(onReserve).toHaveBeenCalledOnce();
    expect(fakeFetch).toHaveBeenCalledTimes(8);
    const urls = fakeFetch.mock.calls.map(([request]) => new URL(String(request)));
    expect(urls.map(({ pathname }) => pathname)).toEqual([
      '/api/v2/categories/services-logistics-moving/history',
      ...conditions.domestic.map(({ slug }) => `/api/v2/questions/${slug}/history`),
    ]);
    expect(urls.every(({ searchParams }) => searchParams.get('weeks') === '10' && searchParams.get('language') === 'ko')).toBe(true);
    const raw = await readFile(outputPath, 'utf8');
    expect(raw).not.toMatch(/"rank"\s*:/);
    const { slug } = conditions.domestic[0];
    expect(JSON.parse(raw)).toMatchObject({
      schemaVersion: 1, source: 'api-history', weeks: [week1, week2, week3], categoryWeeks: [week1, week2, week3],
      byCondition: { [slug]: { weeks: { [week1]: ['a', 'b'], [week2]: ['b'], [week3]: ['a'] } } },
      weeklyHistory: {
        weeks: [week1, week2, week3], source: 'api-history', avgChurnByCondition: { [slug]: 75 },
        byCondition: { [slug]: { appearedCount: 1, disappearedCount: 1 } },
      },
    });
    expect((await readUsage(usagePath)).weeks['2027-W01']).toMatchObject({ calls: 58, runs: 2 });
    fakeFetch.mockClear();
    expect(await collectHistory(options())).toBe('skipped');
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(await readFile(outputPath, 'utf8')).toBe(raw);
  });

  it('skips when fewer than eight calls remain', async () => {
    const { fakeFetch, options, usagePath, outputPath, attemptPath } = await setup(53);
    const before = await readFile(usagePath, 'utf8');
    expect(await collectHistory(options())).toBe('skipped');
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(await readFile(usagePath, 'utf8')).toBe(before);
    await expect(readFile(outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(attemptPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('records calls spent on a failed response and skips a second attempt without a history file', async () => {
    const { fakeFetch, options, usagePath, outputPath, attemptPath } = await setup();
    fakeFetch.mockImplementationOnce(async () => Response.json({ weeks: [] }))
      .mockImplementationOnce(async () => new Response(null, { status: 503 }));
    await expect(collectHistory(options())).rejects.toThrow();
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect((await readUsage(usagePath)).weeks['2027-W01']).toMatchObject({ calls: 52, runs: 2 });
    await expect(readFile(outputPath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(JSON.parse(await readFile(attemptPath, 'utf8'))).toEqual({
      schemaVersion: 1, attemptedAt: new Date(backfillDate).toISOString(),
    });
    const usageAfterFailure = await readFile(usagePath, 'utf8');
    fakeFetch.mockClear();
    expect(await collectHistory(options())).toBe('skipped');
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(await readFile(usagePath, 'utf8')).toBe(usageAfterFailure);
  });
});
