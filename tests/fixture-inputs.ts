import { readFile } from 'node:fs/promises';
import { graphSchema, questionsSchema, regionsSchema, resultsSchema } from '../scripts/api-data';

export async function readFixture(name: string): Promise<unknown> {
  return JSON.parse(await readFile(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
}

export async function fixtureInputs() {
  const [q, r, g, n, l] = await Promise.all([
    readFixture('questions'), readFixture('regions'), readFixture('graph'),
    readFixture('results-national'), readFixture('results-regional'),
  ]);
  const national = resultsSchema.parse(n);
  if (!national.meta.week_start) throw new Error('Fixture measurement week missing');
  return {
    mode: 'fixture' as const,
    weekStart: national.meta.week_start,
    fetchedAt: national.meta.generated_at,
    questions: questionsSchema.parse(q).questions,
    regions: regionsSchema.parse(r),
    graph: graphSchema.parse(g),
    results: [...national.results, ...resultsSchema.parse(l).results],
  };
}
