import { describe, expect, it, vi } from 'vitest';
import conditions from '../data/conditions.json';
import data from '../data/snapshot.json';
import example from '../fixtures/v2/insights.example.json';
import {
  buildInsights, computeConditionComposition, computeGlobalInsights, computeRawVsSelected,
  computeRegionalEcho, conditionKey,
} from '../src/lib/insights';
import { snapshotSchema } from '../src/lib/schema';
import * as quoteSelection from '../src/lib/select';

const snapshot = snapshotSchema.parse(data);
const [small, packing] = snapshot.conditions;
const insights = buildInsights(snapshot);

describe('snapshot insights', () => {
  it('calculates platform composition for each condition and for combined conditions', () => {
    expect(insights.conditions[small.slug]).toMatchObject({
      label: '원룸·소형 이사', platformMentions: 51, totalMentions: 61, platformPct: 83.6,
    });
    expect(snapshot.conditions.map(({ slug }) => insights.conditions[slug].platformPct))
      .toEqual([83.6, 63.5, 43.2, 26.0, 25.4, 30.4, 50.0]);
    expect(computeConditionComposition(snapshot, [packing.slug, small.slug])).toEqual({
      totalMentions: 135, platformMentions: 98, moverMentions: 37, platformPct: 72.6, moverPct: 27.4,
    });
  });

  it('compares the original and selected small-move cards and identifies concentrated conditions', () => {
    const result = insights.comparisons[small.slug];
    expect(result.rawCards.map(({ name }) => name)).toEqual(['짐싸', '숨고', '미소.kr']);
    expect(result.rawCards.map(({ kind }) => kind)).toEqual(['platform', 'platform', 'platform']);
    expect(result.selectedCards.map(({ name }) => name)).toEqual(['짐싸', '국가대표로지스', '로젠 이사']);
    expect(result).toMatchObject({
      rawAvgOverlapPct: 51.7, selectedAvgOverlapPct: 4.0, overlapDeltaPct: -47.7,
      sameSet: false, concentrated: false,
    });
    expect(snapshot.conditions.map(({ slug }) => insights.comparisons[slug].concentrated))
      .toEqual([false, false, false, true, false, true, false]);
  });

  it('calculates regional and overall echo from brand families', () => {
    expect(Object.values(insights.regions).reduce((sum, region) => sum + region.nationalEchoMentions, 0)).toBe(546);
    expect(computeGlobalInsights(snapshot)).toMatchObject({
      regionalComposition: { totalMentions: 778 },
      regionalNationalEchoPct: 70.2,
      zeroLocalRegionCount: 8,
      avgRegionPairJaccardPct: 28.1,
      coMentionOver50Count: 103,
      coMentionTotalEdges: 220,
    });
    expect(computeRegionalEcho(snapshot, 'gangneung')).toMatchObject({
      totalMentions: 31, localOnlyMentions: 7, localOnlyPct: 22.6,
      platformMentions: 29, platformPct: 93.5, zeroLocalOnly: false,
    });
    expect(computeRegionalEcho(snapshot, 'busan')?.zeroLocalOnly).toBe(true);
    expect(computeRegionalEcho(snapshot, 'unknown')).toBeNull();
  });

  it('builds both comparisons for all condition keys in snapshot order and matches the contract example', () => {
    expect(conditionKey(snapshot, [packing.slug, small.slug])).toBe(`${small.slug}+${packing.slug}`);
    expect(conditionKey(snapshot, [])).toBe('');
    expect(Object.keys(insights.comparisons)).toHaveLength(28);
    expect(Object.keys(insights.comparisonsExcludingPlatforms)).toHaveLength(28);
    expect(Object.keys(insights.regions)).toHaveLength(32);
    expect(insights).toEqual(example);
  });

  it('uses current card ids and regional evidence while leaving original cards independent of region', () => {
    const input = { conditionSlugs: [small.slug, packing.slug], regionSlug: 'gangneung' };
    const result = computeRawVsSelected(snapshot, input);
    const region = snapshot.regions.find(({ slug }) => slug === 'gangneung')!;
    const [first, second, third] = result.selectedCards;
    expect(third).toMatchObject({ mentions: region.mentions[third.id], trials: region.trials });
    expect(first.trials).toBe(small.trials + packing.trials);
    expect(computeRawVsSelected(snapshot, input, [first.id, second.id, third.id])).toEqual(result);
    const replaced = computeRawVsSelected(snapshot, input, [first.id, null, 'unknown']);
    expect(replaced.rawCards).toEqual(computeRawVsSelected(snapshot, { conditionSlugs: input.conditionSlugs }).rawCards);
    expect(replaced.selectedCards).toEqual([first]);
    expect(replaced.selectedAvgOverlapPct).toBeNull();
    expect(replaced.overlapDeltaPct).toBeNull();
  });

  it('keeps national evidence for a default fallback even when the id has regional mentions', () => {
    const input = { conditionSlugs: [small.slug], regionSlug: 'seoul' };
    const fallback = quoteSelection.selectQuotes(snapshot, input);
    const third = fallback.cards[2];
    if (third?.source !== 'national') throw new Error('Expected a national fallback in Seoul');
    const regionalEvidence = { trials: small.trials + 1, mentions: { [third.id]: 2 } };
    const withRegionalMentions = {
      ...snapshot,
      regions: snapshot.regions.map((region) => region.slug === input.regionSlug
        ? { ...region, ...regionalEvidence } : region),
    };
    // Keep the fallback explicit because the selector would now prefer the regional candidate.
    const selectQuotes = vi.spyOn(quoteSelection, 'selectQuotes').mockReturnValue(fallback);
    try {
      const ids = fallback.cards.map((card) => card?.source === 'national' ? card.id : null);
      const result = computeRawVsSelected(withRegionalMentions, input);
      expect(result.selectedCards[2]).toMatchObject({ id: third.id, mentions: third.mentions, trials: small.trials });
      expect(computeRawVsSelected(withRegionalMentions, input, ids)).toEqual(result);
    } finally {
      selectQuotes.mockRestore();
    }
  });

  it('uses the default regional evidence with current ids and no requested conditions', () => {
    const input = { conditionSlugs: [], regionSlug: 'gangneung' };
    const { cards } = quoteSelection.selectQuotes(snapshot, { ...input, conditionSlugs: [conditions.defaultSlug] });
    expect(cards[2]?.source).toBe('regional');
    const ids = cards.map((card) => card && card.source !== 'manual' ? card.id : null);
    expect(computeRawVsSelected(snapshot, input, ids)).toEqual(computeRawVsSelected(snapshot, input));
  });

  it('uses regional evidence for a third-slot replacement allowed by the current anchors', () => {
    const input = { conditionSlugs: [small.slug], regionSlug: 'busan' };
    const { cards, rankings } = quoteSelection.selectQuotes(snapshot, input);
    const replacement = rankings[2].find(({ id, source }) => source === 'regional' &&
      !cards.some((card) => card && card.source !== 'manual' && card.id === id))!;
    const ids = cards.map((card) => card?.source === 'national' ? card.id : null);
    ids[2] = replacement.id;
    expect(computeRawVsSelected(snapshot, input, ids).selectedCards[2]).toMatchObject({
      id: replacement.id, mentions: replacement.mentions, trials: replacement.evidence[0].trials,
    });
  });

  it('returns null percentages when the mention denominator is zero', () => {
    const tiny = {
      ...snapshot,
      conditions: [{ ...small, mentions: {} }],
      regions: [{ ...snapshot.regions[0], mentions: {} }],
    };
    expect(computeConditionComposition(tiny, [small.slug])).toEqual({
      totalMentions: 0, platformMentions: 0, moverMentions: 0, platformPct: null, moverPct: null,
    });
    expect(computeRegionalEcho(tiny, tiny.regions[0].slug)).toMatchObject({
      platformPct: null, moverPct: null, localOnlyPct: null, zeroLocalOnly: true,
    });
    expect(computeGlobalInsights(tiny)).toMatchObject({ regionalNationalEchoPct: null, avgRegionPairJaccardPct: null });
  });
});
