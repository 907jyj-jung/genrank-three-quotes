import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import data from '../data/snapshot.json';
import emptyExample from '../fixtures/v2/weekly-diff.empty.example.json';
import comparedExample from '../fixtures/v2/weekly-diff.compared.example.json';
import { buildWeeklyDiff } from '../scripts/build-weekly-diff';
import { collectSnapshot } from '../scripts/collect';
import { HISTORY_KEEP, listHistoryWeeks, preservePreviousSnapshot, pruneHistory, readPreviousSnapshot } from '../scripts/history';
import { snapshotSchema, weeklyDiffSchema } from '../src/lib/schema';

const snapshot = snapshotSchema.parse(data);
const small = snapshot.conditions[0].slug;
const sample = comparedExample.byCondition[small as keyof typeof comparedExample.byCondition];
const dirs: string[] = [];

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), 'genrank-history-'));
  dirs.push(dataDir);
  return { dataDir, historyDir: join(dataDir, 'history'), snapshotPath: join(dataDir, 'snapshot.json') };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('weekly snapshot history', () => {
  it('preserves only earlier live snapshots and finds the newest one before the current week', async () => {
    const { historyDir } = await setup();
    const previous = { ...snapshot, weekStart: '2026-12-20' };
    const nextWeekStart = snapshot.weekStart;
    expect(await preservePreviousSnapshot({ previous: { ...previous, mode: 'fixture' }, nextWeekStart, historyDir })).toBe(false);
    expect(await preservePreviousSnapshot({ previous: snapshot, nextWeekStart, historyDir })).toBe(false);
    expect(await preservePreviousSnapshot({
      previous: { ...snapshot, weekStart: '2027-01-03' }, nextWeekStart, historyDir,
    })).toBe(false);
    expect(await listHistoryWeeks(historyDir)).toEqual([]);
    expect(await preservePreviousSnapshot({ previous, nextWeekStart, historyDir })).toBe(true);
    await preservePreviousSnapshot({ previous: snapshot, nextWeekStart: '2027-01-03', historyDir });
    expect(await listHistoryWeeks(historyDir)).toEqual(['2026-12-20', '2026-12-27']);
    expect(await readPreviousSnapshot(historyDir, nextWeekStart)).toEqual(previous);
    expect(await readPreviousSnapshot(historyDir, previous.weekStart)).toBeNull();
  });

  it('prunes to the newest eight dated snapshots and leaves unrelated entries alone', async () => {
    const { historyDir } = await setup();
    const weeks = Array.from({ length: 10 }, (_, index) => {
      const day = new Date('2026-12-27');
      day.setUTCDate(day.getUTCDate() - index * 7);
      return day.toISOString().slice(0, 10);
    }).sort();
    await mkdir(historyDir);
    await Promise.all([
      ...weeks.map((week) => writeFile(join(historyDir, `${week}.json`), '{}')),
      writeFile(join(historyDir, 'note.json'), '{}'),
      mkdir(join(historyDir, '2020-01-01.json')),
    ]);
    await pruneHistory(historyDir);
    expect(await listHistoryWeeks(historyDir)).toEqual(weeks.slice(-HISTORY_KEEP));
    expect(await readFile(join(historyDir, 'note.json'), 'utf8')).toBe('{}');
  });

  it('builds a validated diff with national and regional changes from two fixture weeks', async () => {
    const { dataDir, historyDir, snapshotPath } = await setup();
    const previous = structuredClone(snapshot);
    previous.weekStart = '2026-12-20';
    previous.conditions[0].mentions['df78fa35-1faf-4c79-a393-0f91201c31a3'] = 5;
    previous.conditions[0].mentions['0f2f99cf-24a2-4cb7-b28e-ff55d9f8b465'] = 1;
    await preservePreviousSnapshot({ previous, nextWeekStart: snapshot.weekStart, historyDir });
    await writeFile(snapshotPath, JSON.stringify(snapshot));
    const result = await buildWeeklyDiff({ dataDir });
    expect(result).toMatchObject({
      status: 'compared', previousWeek: '2026-12-20', currentWeek: '2026-12-27', weeklyHistory: null,
    });
    expect(Object.keys(result.byCondition)).toHaveLength(28);
    const diff = result.byCondition[small];
    expect(diff.added.map(({ name }) => name)).toEqual(['로젠 이사']);
    expect(diff.removed.map(({ name }) => name)).toEqual(['통인 익스프레스']);
    expect(diff.kept.map(({ name }) => name)).toEqual(['짐싸', '국가대표로지스']);
    expect(diff.mentionSetChurnPct).toEqual(expect.any(Number));
    expect(diff).toMatchObject(sample);
    expect(JSON.parse(await readFile(join(dataDir, 'weekly-diff.json'), 'utf8'))).toEqual(result);
  });

  it('writes the empty contract state and attaches a backfill summary when available', async () => {
    const { dataDir, snapshotPath } = await setup();
    await writeFile(snapshotPath, JSON.stringify(snapshot));
    expect(await buildWeeklyDiff({ dataDir })).toEqual(emptyExample);
    expect(emptyExample.nextRefreshDate).toBe('2027-01-05');
    expect(weeklyDiffSchema.safeParse({ ...emptyExample, status: 'compared' }).success).toBe(false);
    const weeklyHistory = {
      weeks: ['2026-12-20', '2026-12-27'], source: 'api-history',
      avgChurnByCondition: { [small]: 12.3 },
      byCondition: { [small]: { appearedCount: 1, disappearedCount: 2 } },
    };
    await writeFile(join(dataDir, 'weekly-history.json'), JSON.stringify({ schemaVersion: 1, weeklyHistory }));
    expect(await buildWeeklyDiff({ dataDir })).toEqual({ ...emptyExample, weeklyHistory });
  });

  it.each(['{', '{"weeklyHistory":{}}'])('warns and writes a diff for invalid history %s', async (history) => {
    const { dataDir, snapshotPath } = await setup();
    await writeFile(snapshotPath, JSON.stringify(snapshot));
    await writeFile(join(dataDir, 'weekly-history.json'), history);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await buildWeeklyDiff({ dataDir });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('weekly-history.json'));
      expect(result).toEqual(emptyExample);
      expect(JSON.parse(await readFile(join(dataDir, 'weekly-diff.json'), 'utf8'))).toEqual(result);
    } finally {
      warn.mockRestore();
    }
  });

  it('can archive and prune from a fixture collection with an explicit history directory', async () => {
    const { historyDir, snapshotPath } = await setup();
    const previous = { ...snapshot, weekStart: '2026-12-20' };
    await writeFile(snapshotPath, JSON.stringify(previous));
    const defaults = await collectSnapshot({ fixtureMode: true, snapshotPath });
    expect(defaults.snapshot?.mode).toBe('fixture');
    expect(await listHistoryWeeks(historyDir)).toEqual([]);

    for (let index = 1; index <= HISTORY_KEEP; index++) {
      const date = new Date(previous.weekStart);
      date.setUTCDate(date.getUTCDate() - index * 7);
      await preservePreviousSnapshot({
        previous: { ...previous, weekStart: date.toISOString().slice(0, 10) },
        nextWeekStart: previous.weekStart, historyDir,
      });
    }
    await writeFile(snapshotPath, JSON.stringify(previous));
    const result = await collectSnapshot({ fixtureMode: true, snapshotPath, historyDir });
    expect(result).toMatchObject({ status: 'written', snapshot: { mode: 'fixture', weekStart: snapshot.weekStart } });
    expect(await listHistoryWeeks(historyDir)).toHaveLength(HISTORY_KEEP);
    expect(await readPreviousSnapshot(historyDir, snapshot.weekStart)).toEqual(previous);
  });

  it('prunes after writing a snapshot even when there is no prior snapshot to archive', async () => {
    const { historyDir, snapshotPath } = await setup();
    const weeks = Array.from({ length: HISTORY_KEEP + 1 }, (_, index) => {
      const date = new Date(snapshot.weekStart);
      date.setUTCDate(date.getUTCDate() - (index + 1) * 7);
      return date.toISOString().slice(0, 10);
    }).reverse();
    await mkdir(historyDir);
    await Promise.all(weeks.map((week) => writeFile(join(historyDir, `${week}.json`), '{}')));

    expect((await collectSnapshot({ fixtureMode: true, snapshotPath, historyDir })).status).toBe('written');
    expect(await listHistoryWeeks(historyDir)).toEqual(weeks.slice(-HISTORY_KEEP));
  });
});
