import { describe, expect, it } from 'vitest';
import data from '../data/snapshot.json';
import example from '../fixtures/v2/insights.example.json';
import {
  buildInsights, computeConditionComposition, computeGlobalInsights, computeRawVsSelected,
  computeRegionalEcho, conditionKey,
} from '../src/lib/insights';
import { snapshotSchema } from '../src/lib/schema';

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
