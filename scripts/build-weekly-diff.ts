import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { buildEmptyWeeklyDiff, computeWeeklyDiff } from '../src/lib/insights';
import { snapshotSchema, weeklyDiffSchema, weeklyHistorySummarySchema } from '../src/lib/schema';
import type { WeeklyDiff } from '../src/lib/v2-contract';
import { atomicWrite, readPreviousSnapshot } from './history';

const weeklyHistoryFileSchema = z.object({ weeklyHistory: weeklyHistorySummarySchema });

async function readWeeklyHistory(path: string) {
  try {
    const { weeklyHistory } = weeklyHistoryFileSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    return weeklyHistory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      console.warn('weekly-history.json 형식이 잘못되어 주간 이력 없이 비교 파일을 생성합니다.');
      return null;
    }
    throw error;
  }
}

export async function buildWeeklyDiff({
  dataDir = fileURLToPath(new URL('../data/', import.meta.url)),
  historyDir = join(dataDir, 'history'),
}: { dataDir?: string; historyDir?: string } = {}): Promise<WeeklyDiff> {
  const current = snapshotSchema.parse(JSON.parse(await readFile(join(dataDir, 'snapshot.json'), 'utf8')));
  const [previous, weeklyHistory] = await Promise.all([
    readPreviousSnapshot(historyDir, current.weekStart),
    readWeeklyHistory(join(dataDir, 'weekly-history.json')),
  ]);
  const diff = previous ? computeWeeklyDiff(previous, current) : buildEmptyWeeklyDiff(current.weekStart);
  const result = { ...diff, weeklyHistory };
  weeklyDiffSchema.parse(result);
  await atomicWrite(join(dataDir, 'weekly-diff.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await buildWeeklyDiff();
  } catch {
    console.error('주간 변화 파일을 생성하지 못했습니다.');
    process.exitCode = 1;
  }
}
