import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';

export const HISTORY_KEEP = 8;
const HISTORY_FILENAME = /^(\d{4}-\d{2}-\d{2})\.json$/;

export async function atomicWrite(path: string, content: string) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporary = join(directory, `.snapshot-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function listHistoryWeeks(historyDir: string): Promise<string[]> {
  try {
    const entries = await readdir(historyDir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const match = entry.isFile() && HISTORY_FILENAME.exec(entry.name);
      return match ? [match[1]] : [];
    }).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function preservePreviousSnapshot({ previous, nextWeekStart, historyDir }: {
  previous?: Snapshot | null;
  nextWeekStart: string;
  historyDir: string;
}): Promise<boolean> {
  if (!previous || previous.mode !== 'live' || previous.weekStart >= nextWeekStart) return false;
  await atomicWrite(join(historyDir, `${previous.weekStart}.json`), JSON.stringify(previous, null, 2) + '\n');
  return true;
}

export async function pruneHistory(historyDir: string, keep = HISTORY_KEEP): Promise<void> {
  const weeks = await listHistoryWeeks(historyDir);
  const expired = weeks.slice(0, Math.max(0, weeks.length - keep));
  await Promise.all(expired.map((week) => rm(join(historyDir, `${week}.json`), { force: true })));
}

export async function readPreviousSnapshot(historyDir: string, currentWeekStart: string): Promise<Snapshot | null> {
  const week = (await listHistoryWeeks(historyDir)).findLast((candidate) => candidate < currentWeekStart);
  if (!week) return null;
  const snapshot = snapshotSchema.parse(JSON.parse(await readFile(join(historyDir, `${week}.json`), 'utf8')));
  if (snapshot.weekStart !== week) throw new Error('기록 파일 이름과 측정 주가 일치하지 않습니다.');
  return snapshot;
}
