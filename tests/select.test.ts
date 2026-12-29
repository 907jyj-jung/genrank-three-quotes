import { describe, expect, it } from 'vitest';
import conditions from '../data/conditions.json';
import { buildSnapshot } from '../scripts/build-snapshot';
import { evidenceSentences, fallbackMessage } from '../src/lib/evidence';
import { overlap, putManualCard, replaceCard, selectQuotes, type CandidateCard, type Card } from '../src/lib/select';
import { fixtureInputs } from './fixture-inputs';

const { snapshot } = buildSnapshot(await fixtureInputs());
const national = { conditionSlugs: [conditions.defaultSlug] };

function isCandidate(card: Card | null): card is CandidateCard {
  return !!card && card.source !== 'manual';
}

describe('quote selection', () => {
  it.each(conditions.domestic)('fills and diversifies all three slots for $label', ({ slug }) => {
    const input = { conditionSlugs: [slug] };
    const result = selectQuotes(snapshot, input);
    const cards = result.cards.filter(isCandidate);
    expect(cards).toHaveLength(3);
    expect(new Set(cards.map(({ id }) => id)).size).toBe(3);
    expect(new Set(cards.map(({ entity }) => entity.family)).size).toBe(3);
    expect(cards.filter(({ entity }) => entity.kind === 'platform').length).toBeLessThanOrEqual(1);
    expect(result).toEqual(selectQuotes(snapshot, input));

    const [first, second] = cards;
    const plainSecond = result.rankings[1].toSorted((a, b) => b.fit - a.fit || (a.id < b.id ? -1 : 1))[0];
    expect(plainSecond).toBeDefined();
    expect(overlap(snapshot.graph, first.id, second.id))
      .toBeLessThanOrEqual(overlap(snapshot.graph, first.id, plainSecond.id));
  });

  it('uses distinct small and storage selections and handles zero conditions', () => {
    const ids = (slug: string) => selectQuotes(snapshot, { conditionSlugs: [slug] }).cards
      .filter(isCandidate).map(({ id }) => id).sort();
    expect(ids(conditions.domestic[0].slug)).not.toEqual(ids(conditions.domestic[4].slug));
    expect(selectQuotes(snapshot, { conditionSlugs: [] }).cards).toEqual([null, null, null]);
  });

  it('excludes platforms when requested across all regions and conditions', () => {
    for (const { slug } of conditions.domestic) {
      for (const region of snapshot.regions) {
        const result = selectQuotes(snapshot, { conditionSlugs: [slug], regionSlug: region.slug, excludePlatforms: true });
        const cards = result.cards.filter(isCandidate);
        expect(cards).toHaveLength(3);
        expect(cards.every(({ entity }) => entity.kind === 'mover')).toBe(true);
        expect(cards[2].source === 'regional' || !!result.fallbackReason).toBe(true);
      }
    }
  });

  it('prefers local evidence and explains a regional or nationwide fallback', () => {
    const local = selectQuotes(snapshot, { ...national, regionSlug: 'busan' });
    expect(local.cards[2]).toMatchObject({ source: 'regional', evidence: [{ slug: 'services-logistics-moving--busan' }] });
    expect(local.fallbackReason).toBeUndefined();
    const missing = selectQuotes(snapshot, { ...national, regionSlug: 'seoul' });
    expect(missing.cards[2]).toMatchObject({ source: 'national' });
    expect(missing.fallbackReason).toBe('region-unavailable');
    expect(fallbackMessage(missing.fallbackReason!)).toContain('전국 기록');
    const emptyRegion = { ...snapshot, regions: [{ ...snapshot.regions[0], mentions: {} }] };
    const fallback = selectQuotes(emptyRegion, { ...national, regionSlug: emptyRegion.regions[0].slug });
    expect(fallback.fallbackReason).toBe('no-eligible-regional-mover');
    expect(selectQuotes(snapshot, national).fallbackReason).toBe('no-region-selected');
  });

  it('relaxes regional mentions to two and can replace a single slot while preserving constraints', () => {
    const initial = selectQuotes(snapshot, national);
    const alternative = initial.rankings[2].find(({ id }) => id !== (initial.cards[2] as CandidateCard).id)!;
    const region = { ...snapshot.regions[0], mentions: { [alternative.id]: 2 } };
    const data = { ...snapshot, regions: [region] };
    const input = { ...national, regionSlug: region.slug };
    const { cards } = selectQuotes(data, input);
    expect(cards[2]).toMatchObject({ source: 'regional', id: alternative.id, mentions: 2 });
    const next = replaceCard(data, input, cards, 2);
    expect(next[0]).toBe(cards[0]);
    expect(next[1]).toBe(cards[1]);
    expect(next[2]).not.toBe(cards[2]);
    const nextCandidates = next.filter(isCandidate);
    expect(new Set(nextCandidates.map(({ entity }) => entity.family)).size).toBe(3);
    expect(nextCandidates.filter(({ entity }) => entity.kind === 'platform').length).toBeLessThanOrEqual(1);
    const seen = selectQuotes(data, input).rankings[2].map(({ id }) => id);
    expect(replaceCard(data, input, cards, 2, seen)).toBe(cards);
  });

  it('rejects a duplicate manual brand and gives direct entries their own evidence', () => {
    const { cards } = selectQuotes(snapshot, national);
    const first = cards[0] as CandidateCard;
    expect(putManualCard(snapshot, national, cards, 2, first.entity.displayName)).toBe(cards);
    const next = putManualCard(snapshot, national, cards, 2, ' 우리 동네 이사업체 ');
    expect(next[2]).toMatchObject({ source: 'manual', name: '우리 동네 이사업체' });
    expect(evidenceSentences(next[2]!, 2, snapshot.graph)).toEqual(['직접 넣은 업체']);
  });

  it('uses defined overlap defaults and aggregates evidence from two conditions', () => {
    const g = { nodes: { a: 10, b: 8, c: 5 }, edges: [['a', 'b', 12]] as [string, string, number][] };
    expect(overlap(g, 'a', 'b')).toBe(1);
    expect(overlap(g, 'a', 'c')).toBe(0);
    expect(overlap(g, 'a', 'missing')).toBe(0.5);
    const { cards } = selectQuotes(snapshot, { conditionSlugs: [conditions.domestic[0].slug, conditions.defaultSlug] });
    expect(evidenceSentences(cards[0]!, 0, snapshot.graph)[0]).toContain('48개 중');
    expect(evidenceSentences(cards[1]!, 1, snapshot.graph, cards[0])).toHaveLength(2);
  });
});
