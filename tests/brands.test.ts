import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import brands from '../data/brands.json';
import { brandsSchema, buildSnapshot } from '../scripts/build-snapshot';
import { replacementCandidates, selectQuotes, type Card } from '../src/lib/select';
import { fixtureInputs } from './fixture-inputs';

const root = fileURLToPath(new URL('../', import.meta.url));
const input = await fixtureInputs();
const { snapshot, unreviewed } = buildSnapshot(input);
const entries = Object.values(brands.byId);

describe('brand classification', () => {
  it.each(['24번가', '모두이사'])('classifies %s as a platform', (name) => {
    const entry = entries.find((item) => item.name === name)!;
    expect(entry.kind).toBe('platform');
    expect(snapshot.entities[entry.id]).toMatchObject({ name, kind: 'platform' });
  });

  it('keeps official evidence URL for 24번가 without rank phrasing', () => {
    const byIdEntry = entries.find((item) => item.name === '24번가')!;
    const familyEntry = brands.families.find((item) => item.family === '24번가')!;
    expect(byIdEntry.note).toContain('https://www.24st.co.kr/24st/');
    expect(familyEntry.note).toContain('https://www.24st.co.kr/24st/');
  });

  it('contains no numeric rank expressions in any tracked file', () => {
    const rankChar = String.fromCodePoint(0xc704);
    const rankPattern = new RegExp(`\\d+\\s*${rankChar}`);
    const sample = ['전국 ', '9', rankChar].join('');
    expect(rankPattern.test(sample)).toBe(true);

    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);
    const hits: string[] = [];
    for (const rel of tracked) {
      const buf = readFileSync(join(root, rel));
      if (buf.includes(0)) continue;
      const lines = buf.toString('utf8').split(/\r?\n/);
      lines.forEach((line, index) => {
        if (rankPattern.test(line)) hits.push(`${rel}:${index + 1}`);
      });
    }
    expect(hits).toEqual([]);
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
