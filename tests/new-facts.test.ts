import { describe, expect, it } from 'vitest';
import data from '../data/snapshot.json';
import { buildNewFacts } from '../scripts/new-facts';
import factsFile from '../src/data/new-facts.json';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';

const snapshot = snapshotSchema.parse(data);
const [condition] = snapshot.conditions;
const [region] = snapshot.regions;
const entity = Object.values(snapshot.entities)[0];

const example: Snapshot = {
  ...snapshot,
  entities: {
    alpha: { ...entity, kind: 'mover', family: 'alpha' },
    alphaBranch: { ...entity, kind: 'mover', family: 'alpha' },
    beta: { ...entity, kind: 'mover', family: 'beta' },
    gamma: { ...entity, kind: 'mover', family: 'gamma' },
    app: { ...entity, kind: 'platform', family: 'app' },
    unknown: { ...entity, kind: 'unreviewed', family: 'unknown' },
  },
  regions: [
    { ...region, slug: 'a', mentions: { alpha: 2, app: 1 } },
    { ...region, slug: 'b', mentions: { alphaBranch: 3, app: 1 } },
    { ...region, slug: 'c', mentions: { beta: 2, app: 1 } },
    { ...region, slug: 'd', mentions: { beta: 0, app: 5, unknown: 2 } },
  ],
  conditions: [
    { ...condition, slug: 'first', mentions: { alpha: 3, alphaBranch: 2, beta: 3, app: 20 } },
    { ...condition, slug: 'second', mentions: { alphaBranch: 4, beta: 0, gamma: 6 } },
  ],
};

describe('new facts', () => {
  it('reproduces the stored artifact from the committed snapshot', () => {
    expect(buildNewFacts(snapshot)).toEqual(factsFile);
  });

  it('counts each eligible region pair once and treats branches as the same brand', () => {
    const fact = buildNewFacts(example).facts.find(({ id }) => id === 'regional-mover-gaps');
    expect(fact?.values).toEqual({
      regionCountWithMovers: 3,
      regionPairCount: 3,
      noSharedMoverPairCount: 2,
      sharedPlatformAmongNoSharedMoverPairCount: 2,
      noSharedMoverPairPct: 66.7,
    });
  });

  it('counts a brand once per condition and sums its mentions across aliases', () => {
    const fact = buildNewFacts(example).facts.find(({ id }) => id === 'movers-across-conditions');
    expect(fact?.values).toEqual({
      conditionCount: 2,
      moverFamilyCount: 3,
      moverFamilyInEveryConditionCount: 1,
      mentionsOfMoversInEveryCondition: 9,
      totalMoverMentions: 18,
      mentionsOfMoversInEveryConditionPct: 50,
    });
  });

  it('hides the headline when every denominator is zero', () => {
    const empty = buildNewFacts({ ...example, regions: [example.regions[0]], conditions: [] });
    expect(empty.facts).toEqual([]);
    expect(empty.headline).toBe('');
    expect(empty.value).toBe(0);
    expect(empty.unit).toBe('');
    expect(empty.computedAt).toBe(example.fetchedAt);
  });

  it('falls back to the national fact when no region pair can be compared', () => {
    const national = buildNewFacts({ ...example, regions: [example.regions[0]] });
    expect(national.facts.map(({ id }) => id)).toEqual(['movers-across-conditions']);
    expect(national.headline).toBe(national.facts[0].sentence);
    expect(national.value).toBe(1);
    expect(national.unit).toBe('곳');
  });

  it('provides the top-level fields the screen reads', () => {
    expect(Object.keys(factsFile)).toEqual(['schemaVersion', 'weekStart', 'headline', 'value', 'unit', 'source', 'computedAt', 'generatedFrom', 'facts']);
    expect(factsFile.schemaVersion).toBe(1);
    expect(factsFile.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof factsFile.headline).toBe('string');
    expect(factsFile.headline.trim()).not.toBe('');
    expect(Array.from(factsFile.headline).length).toBeLessThanOrEqual(45);
    expect(factsFile.headline).toBe(factsFile.facts[0].sentence);
    expect(Number.isFinite(factsFile.value)).toBe(true);
    expect(factsFile.value).toBe(factsFile.facts[0].values.noSharedMoverPairCount);
    expect(factsFile.unit).toBe('쌍');
    expect(factsFile.source).toEqual({ file: 'data/snapshot.json', script: 'scripts/new-facts.ts', command: 'npm run facts:new' });
    expect(factsFile.computedAt).toBe(snapshot.fetchedAt);
    expect(factsFile.generatedFrom).toEqual(['data/snapshot.json']);
  });

  it('pins the confirmed numbers in the stored facts', () => {
    const [regional, national] = factsFile.facts;
    expect(regional.values).toMatchObject({ regionPairCount: 496, noSharedMoverPairCount: 201, sharedPlatformAmongNoSharedMoverPairCount: 178 });
    expect(national.values).toMatchObject({ moverFamilyCount: 12, moverFamilyInEveryConditionCount: 3, conditionCount: 7, totalMoverMentions: 258, mentionsOfMoversInEveryCondition: 189 });
  });

  it('provides the required fields and counts spaces in each published sentence', () => {
    expect(factsFile.schemaVersion).toBe(1);
    expect(factsFile.weekStart).toBe(snapshot.weekStart);
    expect(factsFile.generatedFrom).toEqual(['data/snapshot.json']);
    expect(factsFile.facts).toHaveLength(2);
    for (const fact of factsFile.facts) {
      expect(fact.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(fact.sentence).toMatch(/\d/);
      expect(Array.from(fact.sentence).length).toBeGreaterThanOrEqual(10);
      expect(Array.from(fact.sentence).length).toBeLessThanOrEqual(45);
      for (const text of [fact.detail, fact.method, fact.limitations]) expect(text.trim()).not.toBe('');
      const values = Object.values(fact.values);
      expect(values.length).toBeGreaterThan(0);
      expect(values.every(Number.isFinite)).toBe(true);
      expect(fact.sources.length).toBeGreaterThan(0);
      for (const source of fact.sources) {
        expect(factsFile.generatedFrom).toContain(source.file);
        expect(source.fields.trim()).not.toBe('');
      }
    }
  });
});
