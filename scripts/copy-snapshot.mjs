import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const directory = new URL('../public/data/', import.meta.url);
const snapshot = new URL('../data/snapshot.json', import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(snapshot, new URL('snapshot.json', directory));

const weeklyDiff = new URL('weekly-diff.json', directory);
try {
  await copyFile(new URL('../data/weekly-diff.json', import.meta.url), weeklyDiff);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const { tsImport } = await import('tsx/esm/api');
  const { buildEmptyWeeklyDiff } = await tsImport('../src/lib/insights.ts', import.meta.url);
  const { weekStart } = JSON.parse(await readFile(snapshot, 'utf8'));
  await writeFile(weeklyDiff, JSON.stringify(buildEmptyWeeklyDiff(weekStart), null, 2) + '\n');
}
