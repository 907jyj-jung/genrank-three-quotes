import { open, readFile, rm, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { isValidIsoWeek, isoWeek } from '../src/lib/budget';

export type UsageLedgerErrorCode = 'MISSING' | 'CORRUPT' | 'FUTURE_WEEK' | 'LOCKED' | 'RESERVE_FAILED';

export class UsageLedgerError extends Error {
  constructor(
    public readonly code: UsageLedgerErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'UsageLedgerError';
  }
}

const usageSchema = z.strictObject({
  weeks: z.record(z.string().regex(/^\d{4}-W\d{2}$/), z.strictObject({
    calls: z.number().int().nonnegative(),
    runs: z.number().int().nonnegative(),
    updatedAt: z.iso.datetime({ offset: true }),
  })),
});
export type Usage = z.infer<typeof usageSchema>;

export function validateUsage(usage: Usage, currentWeek?: string): Usage {
  if (currentWeek !== undefined && !isValidIsoWeek(currentWeek)) {
    throw new UsageLedgerError('CORRUPT', `유효하지 않은 현재 ISO 주입니다: ${currentWeek}`);
  }
  for (const [week, entry] of Object.entries(usage.weeks)) {
    if (!isValidIsoWeek(week)) {
      throw new UsageLedgerError('CORRUPT', `사용량 장부에 유효하지 않은 ISO 주(${week})가 있습니다.`);
    }
    const updated = new Date(entry.updatedAt);
    if (!Number.isFinite(updated.getTime()) || isoWeek(updated) !== week) {
      throw new UsageLedgerError('CORRUPT', `사용량 장부의 ${week} 기록 시각이 해당 ISO 주(KST)와 일치하지 않습니다.`);
    }
    if (currentWeek !== undefined && week > currentWeek) {
      throw new UsageLedgerError('FUTURE_WEEK', `사용량 장부에 현재 주(${currentWeek})보다 미래인 주(${week})가 기록되어 있습니다.`);
    }
  }
  return usage;
}

export async function readUsageFile(path: string, currentWeek?: string): Promise<{ usage: Usage; raw: string }> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new UsageLedgerError('MISSING', '사용량 장부(usage.json)가 없어 수집을 중단했습니다.', { cause: error });
    }
    throw error;
  }
  let parsed: Usage;
  try {
    parsed = usageSchema.parse(JSON.parse(raw));
  } catch (error) {
    throw new UsageLedgerError('CORRUPT', '사용량 장부(usage.json) 형식이 손상되었습니다.', { cause: error });
  }
  return { usage: validateUsage(parsed, currentWeek), raw };
}

export async function readUsage(path: string, currentWeek?: string): Promise<Usage> {
  return (await readUsageFile(path, currentWeek)).usage;
}

export function usedIn(usage: Usage, week: string) {
  return usage.weeks[week]?.calls ?? 0;
}

export function withUsage(usage: Usage, week: string, add: number, at: Date, newRun: boolean, keep = 12) {
  if (!isValidIsoWeek(week) || !Number.isFinite(at.getTime()) || isoWeek(at) !== week) {
    throw new UsageLedgerError('CORRUPT', `기록할 주(${week})와 시각이 일치하지 않습니다.`);
  }
  validateUsage(usage, week);
  const current = usage.weeks[week];
  const weeks = { ...usage.weeks, [week]: {
    calls: (current?.calls ?? 0) + add,
    runs: (current?.runs ?? 0) + (newRun ? 1 : 0),
    updatedAt: at.toISOString(),
  } };
  const kept = Object.keys(weeks).sort().slice(-keep);
  return JSON.stringify({ weeks: Object.fromEntries(kept.map((key) => [key, weeks[key]])) }, null, 2) + '\n';
}

export function usageLockPath(usagePath: string): string {
  return join(dirname(usagePath), '.usage.lock');
}

export async function acquireUsageLock(usagePath: string): Promise<() => Promise<void>> {
  const lockPath = usageLockPath(usagePath);
  let handle: FileHandle;
  try {
    handle = await open(lockPath, 'wx');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      throw new UsageLedgerError('LOCKED', '다른 수집 실행이 사용량 장부 잠금을 보유하고 있습니다.', { cause: error });
    }
    if (code === 'ENOENT') {
      throw new UsageLedgerError('MISSING', '사용량 장부(usage.json) 디렉터리가 없습니다.', { cause: error });
    }
    throw error;
  }
  try {
    await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }) + '\n', 'utf8');
  } finally {
    await handle.close();
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await rm(lockPath, { force: true });
  };
}
