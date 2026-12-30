import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectSnapshot } from '../scripts/collect';
import { BudgetExceededError, createGenRankClient } from '../scripts/genrank';
import { readUsage, UsageLedgerError, usedIn } from '../scripts/usage';
import { LEDGER_EXIT_CODE, MAX_PLANNED_CALLS, WEEKLY_CAP, isoWeek } from '../src/lib/budget';
import { readFixture } from './fixture-inputs';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

function sampleTimestampForWeek(week: string): string {
  const [, y, w] = /^(\d{4})-W(\d{2})$/.exec(week)!;
  const year = Number(y);
  const num = Number(w);
  const DAY = 86_400_000;
  const jan4 = Date.UTC(year, 0, 4);
  const weekday = (new Date(jan4).getUTCDay() + 6) % 7;
  const mon1 = jan4 - weekday * DAY;
  return new Date(mon1 + (num - 1) * 7 * DAY + 3 * 3_600_000).toISOString();
}

async function setup(weeks: Record<string, number> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'genrank-usage-'));
  dirs.push(dir);
  const usagePath = join(dir, 'usage.json');
  await writeFile(usagePath, JSON.stringify({ weeks: Object.fromEntries(Object.entries(weeks).map(([week, calls]) =>
    [week, { calls, runs: 1, updatedAt: sampleTimestampForWeek(week) }])) }));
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

  it('refuses to call API or create usage.json when usage.json is missing', async () => {
    const paths = await setup();
    await rm(paths.usagePath);
    const fetchFn = fakeApi();
    await expect(run(paths, '2027-01-05T10:17:00+09:00', fetchFn)).rejects.toMatchObject({ name: 'UsageLedgerError', code: 'MISSING' });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(existsSync(paths.usagePath)).toBe(false);

    const script = fileURLToPath(new URL('./usage-cli.ts', import.meta.url));
    const cli = spawnSync(process.execPath, ['--import', 'tsx', script, paths.snapshotPath], {
      encoding: 'utf8', env: { ...process.env, GENRANK_API_KEY: 'fake-test-key' },
    });
    expect(cli.status).toBe(LEDGER_EXIT_CODE);
    expect(cli.stdout).not.toContain('called');
    expect(existsSync(paths.usagePath)).toBe(false);
  });

  it('rejects edited week keys whose updatedAt falls in a different KST ISO week', async () => {
    const paths = await setup();
    await run(paths, '2027-01-05T10:17:00+09:00', fakeApi());
    const parsed = JSON.parse(await readFile(paths.usagePath, 'utf8'));
    parsed.weeks['2026-W01'] = parsed.weeks['2027-W01'];
    delete parsed.weeks['2027-W01'];
    const tampered = JSON.stringify(parsed);
    await writeFile(paths.usagePath, tampered);

    const fetchFn = fakeApi();
    await expect(run(paths, '2027-01-05T10:17:00+09:00', fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await readFile(paths.usagePath, 'utf8')).toBe(tampered);
  });

  it('rejects invalid ISO week keys without calling the API or overwriting usage.json', async () => {
    for (const badWeek of ['2027-W00', '2027-W53', '2027-W99']) {
      const paths = await setup();
      const raw = JSON.stringify({
        weeks: { [badWeek]: { calls: 1, runs: 1, updatedAt: '2027-01-05T01:17:00.000Z' } },
      });
      await writeFile(paths.usagePath, raw);
      const fetchFn = fakeApi();
      await expect(run(paths, '2027-01-05T10:17:00+09:00', fetchFn)).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
      expect(await readFile(paths.usagePath, 'utf8')).toBe(raw);
    }
  });

  it('rejects future week entries and prevents future entries from truncating the current week', async () => {
    const paths = await setup();
    await run(paths, '2027-01-05T10:17:00+09:00', fakeApi());
    const parsed = JSON.parse(await readFile(paths.usagePath, 'utf8'));
    for (let i = 2; i <= 13; i++) {
      const week = `2027-W${String(i).padStart(2, '0')}`;
      parsed.weeks[week] = { calls: 0, runs: 0, updatedAt: sampleTimestampForWeek(week) };
    }
    const tampered = JSON.stringify(parsed);
    await writeFile(paths.usagePath, tampered);

    const fetch1 = fakeApi();
    await expect(run(paths, '2027-01-12T10:00:00+09:00', fetch1)).rejects.toThrow();
    expect(fetch1).not.toHaveBeenCalled();
    expect(await readFile(paths.usagePath, 'utf8')).toBe(tampered);

    const fetch2 = fakeApi();
    await expect(run(paths, '2027-01-05T10:17:00+09:00', fetch2)).rejects.toThrow();
    expect(fetch2).not.toHaveBeenCalled();
    expect(await readFile(paths.usagePath, 'utf8')).toBe(tampered);
  });

  it('serializes simultaneous collectSnapshot calls with an atomic lock so only one collects', async () => {
    const paths = await setup();
    let totalCost = 0;
    const countingApi = () => {
      const base = fakeApi();
      return vi.fn<typeof fetch>(async (request, init) => {
        const url = new URL(String(request));
        const route = url.pathname.slice('/api/v2'.length);
        totalCost += route === '/questions/results'
          ? (url.searchParams.get('slugs') || '').split(',').filter(Boolean).length
          : 1;
        return base(request, init);
      });
    };

    const results = await Promise.allSettled([
      run(paths, '2027-01-05T10:17:00+09:00', countingApi()),
      run(paths, '2027-01-05T10:17:00+09:00', countingApi()),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(totalCost).toBe(48);
    expect(usedIn(await readUsage(paths.usagePath), '2027-W01')).toBe(48);
    expect(existsSync(join(dirname(paths.usagePath), '.usage.lock'))).toBe(false);
  });

  it('aborts without deleting an existing lock file held by another run', async () => {
    const paths = await setup();
    const lockPath = join(dirname(paths.usagePath), '.usage.lock');
    await writeFile(lockPath, '{"pid":999999}\n');
    const fetchFn = fakeApi();
    await expect(run(paths, '2027-01-05T10:17:00+09:00', fetchFn)).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(existsSync(lockPath)).toBe(true);
  });

  it('keeps a valid ledger when a run crosses the KST ISO week boundary', async () => {
    const paths = await setup();
    let current = new Date('2027-01-03T14:59:00Z');
    const base = fakeApi();
    const crossing = vi.fn<typeof fetch>(async (request, init) => {
      if (new URL(String(request)).pathname.endsWith('/graph')) {
        current = new Date('2027-01-03T15:01:00Z');
      }
      return base(request, init);
    });
    await collectSnapshot({
      ...paths, apiKey: 'fake-test-key', client: client(crossing), now: () => current, force: true,
    });
    await run(paths, '2027-01-03T15:02:00Z', fakeApi());
    const usage = await readUsage(paths.usagePath);
    expect(usedIn(usage, '2026-W53')).toBe(48);
    expect(usedIn(usage, '2027-W01')).toBe(48);
  });

  it('makes zero API calls and restores usage.json when reservation callback fails', async () => {
    const paths = await setup({ '2027-W01': 2 });
    const before = await readFile(paths.usagePath, 'utf8');
    const fetchFn = fakeApi();
    await expect(collectSnapshot({
      ...paths,
      apiKey: 'fake-test-key',
      client: client(fetchFn),
      now: at('2027-01-05T10:17:00+09:00'),
      force: true,
      onReserve: async () => { throw new Error('push rejected'); },
    })).rejects.toBeInstanceOf(UsageLedgerError);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await readFile(paths.usagePath, 'utf8')).toBe(before);
  });
});
