import { buildEmptyWeeklyDiff } from './insights';
import { weeklyDiffSchema } from './schema';

const files = import.meta.glob('../../data/weekly-diff.json', { eager: true, import: 'default' });

export function builtWeeklyDiff(weekStart: string) {
  const result = weeklyDiffSchema.safeParse(files['../../data/weekly-diff.json']);
  return result.success ? result.data : buildEmptyWeeklyDiff(weekStart);
}
