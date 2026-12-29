import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectSnapshot } from '../scripts/collect';
import { BudgetExceededError, createGenRankClient } from '../scripts/genrank';
import { readUsage, usedIn } from '../scripts/usage';
import { MAX_PLANNED_CALLS, WEEKLY_CAP, isoWeek } from '../src/lib/budget';
import { readFixture } from './fixture-inputs';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

async function setup(weeks: Record<string, number> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'genrank-usage-'));
  dirs.push(dir);
  const usagePath = join(dir, 'usage.json');
  await writeFile(usagePath, JSON.stringify({ weeks: Object.fromEntries(Object.entries(weeks).map(([week, calls]) =>
    [week, { calls, runs: 1, updatedAt: '2026-12-01T00:00:00.000Z' }])) }));
  return { snapshotPath: join(dir, 'snapshot.json'), usagePath };
}

type Paths = Awaited<ReturnType<typeof setup>>;
const at = (iso: string) => () => new Date(iso);

function fakeApi() {
  return vi.fn<typeof fetch>(async (request) => {
    const url = new URL(String(request));
    const route = url.pathname.slice('/api/v2'.length);
    if (route === '/runs') return Response.json({ runs: [{ week_start: '2026-12-27', status: 'completed' }] });
    if (route === '/regions') return Response.json(await readFixture('regions'));
    if (route.endsWith('/questions')) return Response.json(await readFixture('questions'));
    if (route.endsWith('/graph')) return Response.json(await readFixture('graph'));
    if (route === '/questions/results') {
      return Response.json(await readFixture(url.searchParams.get('slugs')!.includes('--busan') ? 'results-regional' : 'results-national'));
    }
    if (route.startsWith('/entities/')) return new Response('{}', { status: 410 });
    throw new Error('Unexpected route');
  });
}

function client(fetchFn: typeof fetch, cap = WEEKLY_CAP) {
  let time = 0;
  return createGenRankClient({ apiKey: 'fake-test-key', fetch: fetchFn, cap, now: () => time, sleep: async (ms) => { time += ms; } });
}

const run = (paths: Paths, when: string, fetchFn: typeof fetch, force = true) =>
  collectSnapshot({ ...paths, apiKey: 'fake-test-key', client: client(fetchFn), now: at(when), force });

describe('weekly usage ledger', () => {
  it('computes ISO weeks across the year boundary in KST', () => {
    expect(isoWeek(new Date('2026-12-31T12:00:00+09:00'))).toBe('2026-W53');
    expect(isoWeek(new Date('2027-01-03T23:59:00+09:00'))).toBe('2026-W53');
    expect(isoWeek(new Date('2027-01-04T00:00:00+09:00'))).toBe('2027-W01');
    expect(isoWeek(new Date('2024-12-30T12:00:00+09:00'))).toBe('2025-W01');
  });

  it('records a full collection in a fresh week', async () => {
    const paths = await setup();
    await run(paths, '2027-01-05T10:17:00+09:00', fakeApi());
    const usage = await readUsage(paths.usagePath);
    expect(usage.weeks['2027-W01']).toMatchObject({ calls: 48, runs: 1 });
  });

  it('carries usage over within the same ISO week', async () => {
    const paths = await setup({ '2027-W01': 5 });
    await run(paths, '2027-01-05T10:17:00+09:00', fakeApi());
    const seenByNext = vi.fn<typeof fetch>();
    await expect(run(paths, '2027-01-07T09:00:00+09:00', seenByNext)).rejects.toBeInstanceOf(BudgetExceededError);
    const usage = await readUsage(paths.usagePath);
    expect(usage.weeks['2027-W01']).toMatchObject({ calls: 53, runs: 2 });
    expect(seenByNext).not.toHaveBeenCalled();
  });

  it('adds later calls to an earlier stored total of the same week', async () => {
    const paths = await setup();
    const stale = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200, headers: { 'X-GenRank-Stale': '1' } }));
    for (const day of ['2027-01-05T10:00:00+09:00', '2027-01-06T10:00:00+09:00']) {
      await expect(run(paths, day, stale)).rejects.toMatchObject({ code: 'STALE' });
    }
    expect((await readUsage(paths.usagePath)).weeks['2027-W01']).toMatchObject({ calls: 2, runs: 2 });
  });

  it('resets the budget in a new ISO week', async () => {
    const paths = await setup({ '2026-W53': 60 });
    const blocked = fakeApi();
    await expect(run(paths, '2026-12-31T12:00:00+09:00', blocked)).rejects.toBeInstanceOf(BudgetExceededError);
    expect(blocked).not.toHaveBeenCalled();
    await run(paths, '2027-01-04T10:00:00+09:00', fakeApi());
    const usage = await readUsage(paths.usagePath);
    expect(usedIn(usage, '2027-W01')).toBe(48);
    expect(usedIn(usage, '2026-W53')).toBe(60);
  });

  it('refuses before any call when less than the maximum plan remains', async () => {
    const paths = await setup({ '2027-W02': WEEKLY_CAP - MAX_PLANNED_CALLS + 1 });
    const before = await readFile(paths.usagePath, 'utf8');
    for (const force of [false, true]) {
      const fetchFn = vi.fn<typeof fetch>();
      await expect(run(paths, '2027-01-12T10:00:00+09:00', fetchFn, force)).rejects.toBeInstanceOf(BudgetExceededError);
      expect(fetchFn).not.toHaveBeenCalled();
    }
    expect(await readFile(paths.usagePath, 'utf8')).toBe(before);
  });

  it('exits with code 42 from the CLI without calling the API', async () => {
    const paths = await setup({ [isoWeek(new Date())]: 50 });
    const script = fileURLToPath(new URL('./usage-cli.ts', import.meta.url));
    const result = spawnSync(process.execPath, ['--import', 'tsx', script, paths.snapshotPath], {
      encoding: 'utf8', env: { ...process.env, GENRANK_API_KEY: 'fake-test-key' },
    });
    expect(result.status).toBe(42);
    expect(result.stdout).not.toContain('called');
  });

  it('keeps the calls already spent when a run fails midway', async () => {
    const paths = await setup();
    const api = fakeApi();
    const flaky = vi.fn<typeof fetch>(async (request, init) =>
      new URL(String(request)).pathname.endsWith('/graph') ? new Response('{}', { status: 401 }) : api(request, init));
    await expect(run(paths, '2027-01-05T10:17:00+09:00', flaky)).rejects.toMatchObject({ status: 401 });
    expect(usedIn(await readUsage(paths.usagePath), '2027-W01')).toBe(3);
  });

  it('reserves the remaining budget while a run is in progress', async () => {
    const paths = await setup({ '2027-W01': 4 });
    let during = -1;
    const probe = vi.fn<typeof fetch>(async () => {
      during = usedIn(await readUsage(paths.usagePath), '2027-W01');
      return new Response('{}', { status: 401 });
    });
    await expect(run(paths, '2027-01-05T10:17:00+09:00', probe)).rejects.toMatchObject({ status: 401 });
    expect(during).toBe(WEEKLY_CAP);
    expect(usedIn(await readUsage(paths.usagePath), '2027-W01')).toBe(5);
  });

  it('does not touch the ledger in fixture mode and refuses a corrupt ledger', async () => {
    const paths = await setup();
    const fetchFn = vi.fn<typeof fetch>();
    await collectSnapshot(paths);
    expect((await readUsage(paths.usagePath)).weeks).toEqual({});
    await writeFile(paths.usagePath, '{"weeks": 3}');
    await expect(run(paths, '2027-01-05T10:17:00+09:00', fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
