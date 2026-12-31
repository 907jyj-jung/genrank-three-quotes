import { access, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import conditions from '../data/conditions.json';
import { HISTORY_BACKFILL_CALLS, WEEKLY_CAP, isoWeek } from '../src/lib/budget';
import { weeklyHistorySummarySchema } from '../src/lib/schema';
import type { WeeklyHistorySummary } from '../src/lib/v2-contract';
import { CATEGORY } from './build-snapshot';
import { createGenRankClient, type GenRankClient } from './genrank';
import { reserveUsageCommitAndPush } from './git-usage';
import { atomicWrite } from './history';
import { acquireUsageLock, readUsageFile, usedIn, withUsage } from './usage';

const BACKFILL_DATE = '2027-01-05';
const WEEKS_REQUESTED = 10;
const weekStartSchema = z.object({ week_start: z.iso.date() });
const categoryHistorySchema = z.union([
  z.object({ weeks: z.array(z.union([z.iso.date(), weekStartSchema])) })
    .transform(({ weeks }) => weeks.map((week) => typeof week === 'string' ? week : week.week_start)),
  z.object({ points: z.array(weekStartSchema) }).transform(({ points }) => points.map(({ week_start }) => week_start)),
]);
const questionHistorySchema = z.object({
  points: z.array(weekStartSchema.extend({ entity_id: z.string().min(1), mentioned: z.boolean() })),
});

type HistoryClient = Pick<GenRankClient, 'request' | 'used'>;
type MentionWeeks = Record<string, string[]>;

class BackfillDateExpired extends Error {}

function toKstDate(date: Date) {
  return new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

async function getHistory<T>(client: HistoryClient, schema: z.ZodType<T>, path: string, now: () => Date): Promise<T> {
  const checkDate = () => {
    if (toKstDate(now()) !== BACKFILL_DATE) throw new BackfillDateExpired();
  };
  checkDate();
  const response = await client.request(path, { language: 'ko', weeks: WEEKS_REQUESTED }, { beforeSend: checkDate });
  if (response.status !== 'ok') throw new Error('주간 이력 응답을 받지 못했습니다.');
  return schema.parse(response.data);
}

function mentionWeeks({ points }: z.infer<typeof questionHistorySchema>): MentionWeeks {
  const byWeek = new Map<string, Set<string>>();
  for (const { week_start, entity_id, mentioned } of points) {
    const ids = byWeek.get(week_start) ?? new Set<string>();
    if (mentioned) ids.add(entity_id);
    byWeek.set(week_start, ids);
  }
  return Object.fromEntries([...byWeek.keys()].sort().map((week) => [week, [...byWeek.get(week)!].sort()]));
}

function summarize(byCondition: Record<string, { weeks: MentionWeeks }>): WeeklyHistorySummary {
  const weeks = new Set<string>();
  const avgChurnByCondition: WeeklyHistorySummary['avgChurnByCondition'] = {};
  const changes: WeeklyHistorySummary['byCondition'] = {};
  for (const [slug, history] of Object.entries(byCondition)) {
    let previous: ReadonlySet<string> | undefined;
    let total = 0;
    let comparisons = 0;
    for (const [week, ids] of Object.entries(history.weeks)) {
      weeks.add(week);
      const current = new Set(ids);
      const before = previous;
      if (before) {
        const appearedCount = ids.filter((id) => !before.has(id)).length;
        const disappearedCount = [...before].filter((id) => !current.has(id)).length;
        const union = before.size + appearedCount;
        if (union > 0) {
          total += (appearedCount + disappearedCount) / union;
          comparisons++;
        }
        changes[slug] = { appearedCount, disappearedCount };
      }
      previous = current;
    }
    if (comparisons > 0) avgChurnByCondition[slug] = Math.round(total * 1000 / comparisons) / 10;
  }
  return weeklyHistorySummarySchema.parse({
    weeks: [...weeks].sort(), source: 'api-history', avgChurnByCondition, byCondition: changes,
  });
}

async function hasMarker(path: string) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export async function collectHistory({
  dataDir = fileURLToPath(new URL('../data/', import.meta.url)),
  now = () => new Date(),
  client: suppliedClient,
  report = console.log,
  onReserve,
}: {
  dataDir?: string;
  now?: () => Date;
  client?: HistoryClient;
  report?: (message: string) => void;
  onReserve?: (usagePath: string, attemptPath: string) => void | Promise<void>;
} = {}): Promise<'written' | 'skipped'> {
  const skip = (reason: string) => {
    report(`주간 이력 보강 건너뜀 (${reason})`);
    return 'skipped' as const;
  };
  const started = now();
  const kstDate = toKstDate(started);
  if (kstDate !== BACKFILL_DATE) return skip('실행 날짜 아님');
  const outputPath = join(dataDir, 'weekly-history.json');
  const attemptPath = join(dataDir, 'history-backfill-attempt.json');
  if (await hasMarker(outputPath)) return skip('이미 완료됨');
  if (await hasMarker(attemptPath)) return skip('이미 시도함');

  const usagePath = join(dataDir, 'usage.json');
  const release = await acquireUsageLock(usagePath);
  try {
    if (await hasMarker(outputPath)) return skip('이미 완료됨');
    if (await hasMarker(attemptPath)) return skip('이미 시도함');
    const week = isoWeek(started);
    const { usage, raw } = await readUsageFile(usagePath, week);
    if (WEEKLY_CAP - usedIn(usage, week) < HISTORY_BACKFILL_CALLS) return skip('주간 호출 예산 부족');
    const slugs = conditions.domestic.map(({ slug }) => slug);
    if (slugs.length + 1 !== HISTORY_BACKFILL_CALLS) throw new Error('주간 이력 호출 수가 예산과 일치하지 않습니다.');
    let client = suppliedClient;
    if (!client) {
      const apiKey = process.env.GENRANK_API_KEY?.trim();
      if (!apiKey) throw new Error('주간 이력 보강에 API 키가 필요합니다.');
      client = createGenRankClient({ apiKey, cap: HISTORY_BACKFILL_CALLS, maxRetries: 0 });
    }

    if (toKstDate(now()) !== BACKFILL_DATE) return skip('실행 날짜 아님');
    const usedBefore = client.used;
    await atomicWrite(usagePath, withUsage(usage, week, HISTORY_BACKFILL_CALLS, started, true));
    try {
      await atomicWrite(attemptPath, JSON.stringify({ schemaVersion: 1, attemptedAt: started.toISOString() }, null, 2) + '\n');
      await onReserve?.(usagePath, attemptPath);
    } catch (error) {
      await atomicWrite(usagePath, raw);
      throw error;
    }

    try {
      const categoryWeeks = [...new Set(await getHistory(client, categoryHistorySchema, `/categories/${CATEGORY}/history`, now))].sort();
      const byCondition: Record<string, { weeks: MentionWeeks }> = {};
      for (const slug of slugs) {
        const result = await getHistory(client, questionHistorySchema, `/questions/${slug}/history`, now);
        byCondition[slug] = { weeks: mentionWeeks(result) };
      }
      const weeklyHistory = summarize(byCondition);
      await atomicWrite(outputPath, JSON.stringify({
        schemaVersion: 1, fetchedAt: started.toISOString(), source: 'api-history',
        weeks: weeklyHistory.weeks, byCondition, categoryWeeks, weeklyHistory,
      }, null, 2) + '\n');
      report('주간 이력 보강 완료');
      return 'written';
    } catch (error) {
      if (error instanceof BackfillDateExpired) return skip('실행 날짜 아님');
      throw error;
    } finally {
      const finished = now();
      const stamp = isoWeek(finished) === week ? finished : started;
      await atomicWrite(usagePath, withUsage(usage, week, client.used - usedBefore, stamp, true));
    }
  } finally {
    await release();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await collectHistory({
      onReserve: process.argv.includes('--push-reservation') ? async (usagePath, attemptPath) => {
        const output = process.env.GITHUB_OUTPUT;
        reserveUsageCommitAndPush(usagePath, { attemptPath });
        if (output) {
          try {
            await appendFile(output, 'reserved=true\n');
          } catch {
            console.warn('주간 이력 예약 결과를 기록하지 못했습니다.');
          }
        }
      } : undefined,
    });
  } catch {
    console.error('주간 이력 보강에 실패했습니다.');
    process.exitCode = 1;
  }
}
