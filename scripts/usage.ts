import { readFile } from 'node:fs/promises';
import { z } from 'zod';

const usageSchema = z.strictObject({
  weeks: z.record(z.string().regex(/^\d{4}-W\d{2}$/), z.strictObject({
    calls: z.number().int().nonnegative(),
    runs: z.number().int().nonnegative(),
    updatedAt: z.iso.datetime({ offset: true }),
  })),
});
export type Usage = z.infer<typeof usageSchema>;

export async function readUsage(path: string): Promise<Usage> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { weeks: {} };
    throw error;
  }
  return usageSchema.parse(JSON.parse(text));
}

export function usedIn(usage: Usage, week: string) {
  return usage.weeks[week]?.calls ?? 0;
}

export function withUsage(usage: Usage, week: string, add: number, at: Date, newRun: boolean, keep = 12) {
  const current = usage.weeks[week];
  const weeks = { ...usage.weeks, [week]: {
    calls: (current?.calls ?? 0) + add,
    runs: (current?.runs ?? 0) + (newRun ? 1 : 0),
    updatedAt: at.toISOString(),
  } };
  const kept = Object.keys(weeks).sort().slice(-keep);
  return JSON.stringify({ weeks: Object.fromEntries(kept.map((key) => [key, weeks[key]])) }, null, 2) + '\n';
}
