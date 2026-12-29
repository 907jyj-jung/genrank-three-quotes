import { describe, expect, it } from 'vitest';
import brands from '../data/brands.json';
import { brandsSchema, buildSnapshot } from '../scripts/build-snapshot';
import { replacementCandidates, selectQuotes, type Card } from '../src/lib/select';
import { fixtureInputs } from './fixture-inputs';

const input = await fixtureInputs();
const { snapshot, unreviewed } = buildSnapshot(input);
const entries = Object.values(brands.byId);

describe('brand classification', () => {
  it.each(['24번가', '모두이사'])('classifies %s as a platform', (name) => {
    const entry = entries.find((item) => item.name === name)!;
    expect(entry.kind).toBe('platform');
    expect(snapshot.entities[entry.id]).toMatchObject({ name, kind: 'platform' });
  });

  it('ships only reviewed candidates and requires reasons for exclusions', () => {
    expect(() => brandsSchema.parse(brands)).not.toThrow();
    const broken = structuredClone(brands) as typeof brands & { byId: Record<string, { kind: string; note?: string }> };
    const excluded = Object.values(broken.byId).find((item) => item.kind === 'exclude')!;
    delete excluded.note;
    expect(brandsSchema.safeParse(broken).success).toBe(false);
    expect(entries.find((item) => item.name === '홈스토리지')?.note).toMatch(/^storage-only:/);
    expect(Object.values(snapshot.entities).every(({ kind }) => kind === 'mover' || kind === 'platform')).toBe(true);
  });

  it('keeps at most one platform in every three-card result', () => {
    const regions = [null, ...snapshot.regions.map(({ slug }) => slug)];
    const conditions = snapshot.conditions.map(({ slug }) => [slug]);
    const pairs = conditions.flatMap(([a], i) => conditions.slice(i + 1).map(([b]) => [a, b]));
    for (const conditionSlugs of [...conditions, ...pairs]) {
      for (const regionSlug of regions) {
        const { cards } = selectQuotes(snapshot, { conditionSlugs, regionSlug });
        const platforms = cards.filter((card): card is Exclude<Card, { source: 'manual' }> =>
          !!card && card.source !== 'manual' && card.entity.kind === 'platform');
        expect(platforms.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('never selects unreviewed brands', () => {
    expect(unreviewed.length).toBeGreaterThan(0);
    for (const [id] of unreviewed) expect(snapshot.entities[id]).toBeUndefined();

    // Even if an unreviewed entity reaches a snapshot, selection skips it.
    const tainted = structuredClone(snapshot);
    const condition = tainted.conditions[1];
    const region = tainted.regions.find(({ slug }) => slug === 'busan')!;
    const template = Object.values(tainted.entities)[0];
    tainted.entities['new-national'] = { ...template, name: '새 업체', displayName: '새 업체', family: 'new-national', kind: 'unreviewed' };
    tainted.entities['new-regional'] = { ...template, name: '새 지점', displayName: '새 지점', family: 'new-regional', kind: 'unreviewed' };
    condition.mentions['new-national'] = condition.trials;
    region.mentions['new-regional'] = region.trials;
    const selection = { conditionSlugs: [condition.slug], regionSlug: region.slug };
    const { cards, rankings } = selectQuotes(tainted, selection);
    const seen = [...cards, ...rankings.flat(), ...replacementCandidates(tainted, selection, cards, 2)];
    expect(seen.some((card) => card && card.source !== 'manual' && card.entity.kind === 'unreviewed')).toBe(false);
  });
});
