import conditionsConfig from '../../data/conditions.json';
import { isCandidateKind, type Snapshot } from './schema';
import { replacementCandidates, selectQuotes, sharedAnswers, type Card, type Cards, type SelectionInput } from './select';
import type {
  CardChange, CompositionStat, ConditionKey, GlobalInsights, InsightCard, Insights,
  IsoDate, RawVsSelectedDiff, RegionInsight, SelectionDiff, WeeklyDiff,
} from './v2-contract';

type Evidence = Pick<Snapshot['conditions'][number], 'mentions' | 'trials'>;
type Region = Snapshot['regions'][number];

const round = (value: number) => Math.round(value * 10) / 10;
const pct = (count: number, total: number) => total === 0 ? null : Math.round(count * 1000 / total) / 10;
const delta = (before: number | null, after: number | null) =>
  before === null || after === null ? null : round(after - before);

function conditionsFor(snapshot: Snapshot, slugs: readonly string[]) {
  return snapshot.conditions.filter(({ slug }) => slugs.includes(slug));
}

function conditionCombinations(snapshot: Snapshot) {
  const slugs = snapshot.conditions.map(({ slug }) => slug);
  return slugs.flatMap((slug, index) => [[slug], ...slugs.slice(index + 1).map((other) => [slug, other])]);
}

export function conditionKey(snapshot: Snapshot, conditionSlugs: readonly string[]): ConditionKey {
  return conditionsFor(snapshot, conditionSlugs).map(({ slug }) => slug).join('+');
}

function sumEvidence(groups: readonly Evidence[]): Evidence {
  const mentions: Evidence['mentions'] = Object.create(null);
  let trials = 0;
  for (const group of groups) {
    trials += group.trials;
    for (const [id, count] of Object.entries(group.mentions)) mentions[id] = (mentions[id] ?? 0) + count;
  }
  return { mentions, trials };
}

function composition(snapshot: Snapshot, mentions: Evidence['mentions']): CompositionStat {
  let totalMentions = 0;
  let platformMentions = 0;
  for (const [id, count] of Object.entries(mentions)) {
    totalMentions += count;
    if (snapshot.entities[id]?.kind === 'platform') platformMentions += count;
  }
  const moverMentions = totalMentions - platformMentions;
  return {
    totalMentions, platformMentions, moverMentions,
    platformPct: pct(platformMentions, totalMentions),
    moverPct: pct(moverMentions, totalMentions),
  };
}

export function computeConditionComposition(snapshot: Snapshot, conditionSlugs: readonly string[]): CompositionStat {
  return composition(snapshot, sumEvidence(conditionsFor(snapshot, conditionSlugs)).mentions);
}

function families(snapshot: Snapshot, mentions: Evidence['mentions']): Set<string> {
  return new Set(Object.keys(mentions).flatMap((id) => {
    const entity = snapshot.entities[id];
    return entity ? [entity.family] : [];
  }));
}

export function nationalMentionFamilies(snapshot: Snapshot): ReadonlySet<string> {
  return families(snapshot, sumEvidence(snapshot.conditions).mentions);
}

function regionalEcho(snapshot: Snapshot, region: Region, nationalFamilies: ReadonlySet<string>): RegionInsight {
  const stat = composition(snapshot, region.mentions);
  let localOnlyMentions = 0;
  for (const [id, count] of Object.entries(region.mentions)) {
    if (!nationalFamilies.has(snapshot.entities[id]?.family)) localOnlyMentions += count;
  }
  return {
    slug: region.slug, name: region.name, ...stat, localOnlyMentions,
    nationalEchoMentions: stat.totalMentions - localOnlyMentions,
    localOnlyPct: pct(localOnlyMentions, stat.totalMentions),
    zeroLocalOnly: localOnlyMentions === 0,
  };
}

export function computeRegionalEcho(snapshot: Snapshot, regionSlug: string): RegionInsight | null {
  const region = snapshot.regions.find(({ slug }) => slug === regionSlug);
  return region ? regionalEcho(snapshot, region, nationalMentionFamilies(snapshot)) : null;
}

function insightCard(snapshot: Snapshot, id: string, evidence: Evidence): InsightCard[] {
  const entity = snapshot.entities[id];
  if (!entity || !isCandidateKind(entity.kind)) return [];
  return [{
    id, name: entity.displayName, kind: entity.kind, isPlatform: entity.kind === 'platform',
    mentions: evidence.mentions[id] ?? 0, trials: evidence.trials,
  }];
}

function cardsWithEvidence(snapshot: Snapshot, cards: Cards, national: Evidence, region?: Region) {
  return cards.flatMap((card) => card && card.source !== 'manual'
    ? insightCard(snapshot, card.id, card.source === 'regional' && region ? region : national)
    : []);
}

function currentCardsWithEvidence(
  snapshot: Snapshot, ids: readonly (string | null)[], defaultCards: Cards,
  national: Evidence, input: SelectionInput, region?: Region,
) {
  function anchor(id: string | null | undefined): Card | null {
    if (id == null) return null;
    const entity = snapshot.entities[id];
    return entity ? { source: 'manual', name: entity.displayName, family: entity.family, kind: entity.kind, matchedId: id } : null;
  }
  return ids.flatMap((id, index) => {
    if (id === null) return [];
    const defaultCard = defaultCards.find((card) => card && card.source !== 'manual' && card.id === id);
    const regional = defaultCard ? defaultCard.source === 'regional' :
      index === 2 && region && replacementCandidates(snapshot, input, [anchor(ids[0]), anchor(ids[1]), null], 2)
        .some((candidate) => candidate.source === 'regional' && candidate.id === id);
    return insightCard(snapshot, id, regional && region ? region : national);
  });
}

function overlapRatio(shared: number, smaller: number) {
  return smaller === 0 ? 0 : Math.min(1, shared / smaller);
}

function averageOverlap(snapshot: Snapshot, cards: readonly InsightCard[]) {
  let total = 0;
  let pairs = 0;
  for (const [index, { id }] of cards.entries()) {
    for (const other of cards.slice(index + 1)) {
      const counts = sharedAnswers(snapshot.graph, id, other.id);
      if (!counts) continue;
      total += overlapRatio(counts.shared, counts.smaller);
      pairs++;
    }
  }
  return pct(total, pairs);
}

function setCounts<T>(a: ReadonlySet<T>, b: ReadonlySet<T>) {
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection++;
  return { intersection, union: a.size + b.size - intersection };
}

export function computeRawVsSelected(
  snapshot: Snapshot, input: SelectionInput, currentCardIds?: readonly (string | null)[],
): RawVsSelectedDiff {
  const conditionSlugs = conditionsFor(snapshot, input.conditionSlugs.slice(0, 2)).map(({ slug }) => slug);
  const selection = {
    ...input, conditionSlugs: input.conditionSlugs.length === 0
      ? conditionsFor(snapshot, [conditionsConfig.defaultSlug]).map(({ slug }) => slug)
      : conditionSlugs,
  };
  const national = sumEvidence(conditionsFor(snapshot, selection.conditionSlugs));
  const eligible = Object.keys(national.mentions).flatMap((id) => insightCard(snapshot, id, national));
  const threshold = eligible.filter(({ mentions }) => mentions >= 2).length >= 5 ? 2 : 1;
  // All candidates have the same fit denominator, so mentions determine fit order.
  const rawCards = eligible.filter(({ mentions }) => mentions >= threshold)
    .sort((a, b) => b.mentions - a.mentions || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 3);
  const region = snapshot.regions.find(({ slug }) => slug === input.regionSlug);
  const { cards: defaultCards } = selectQuotes(snapshot, selection);
  const selectedCards = currentCardIds
    ? currentCardsWithEvidence(snapshot, currentCardIds, defaultCards, national, selection, region)
    : cardsWithEvidence(snapshot, defaultCards, national, region);
  const rawAvgOverlapPct = averageOverlap(snapshot, rawCards);
  const selectedAvgOverlapPct = averageOverlap(snapshot, selectedCards);
  const { intersection, union } = setCounts(new Set(rawCards.map(({ id }) => id)), new Set(selectedCards.map(({ id }) => id)));
  const sameSet = intersection === union;
  return {
    conditionSlugs, rawCards, selectedCards,
    rawPlatformCount: rawCards.filter(({ isPlatform }) => isPlatform).length,
    selectedPlatformCount: selectedCards.filter(({ isPlatform }) => isPlatform).length,
    rawAvgOverlapPct, selectedAvgOverlapPct, overlapDeltaPct: delta(rawAvgOverlapPct, selectedAvgOverlapPct),
    sameSet, concentrated: sameSet,
  };
}

export function buildInsights(snapshot: Snapshot): Insights {
  const conditions = Object.fromEntries(snapshot.conditions.map(({ slug, label, trials, mentions }) =>
    [slug, { slug, label, trials, ...composition(snapshot, mentions) }]));
  const nationalFamilies = nationalMentionFamilies(snapshot);
  const regions = Object.fromEntries(snapshot.regions.map((region) =>
    [region.slug, regionalEcho(snapshot, region, nationalFamilies)]));
  const comparisons: Insights['comparisons'] = {};
  const comparisonsExcludingPlatforms: Insights['comparisonsExcludingPlatforms'] = {};
  for (const conditionSlugs of conditionCombinations(snapshot)) {
    const key = conditionKey(snapshot, conditionSlugs);
    comparisons[key] = computeRawVsSelected(snapshot, { conditionSlugs });
    const {
      selectedCards, selectedPlatformCount, selectedAvgOverlapPct, overlapDeltaPct, sameSet, concentrated,
    } = computeRawVsSelected(snapshot, { conditionSlugs, excludePlatforms: true });
    comparisonsExcludingPlatforms[key] = {
      selectedCards, selectedPlatformCount, selectedAvgOverlapPct, overlapDeltaPct, sameSet, concentrated,
    };
  }
  return { schemaVersion: 1, weekStart: snapshot.weekStart, conditions, regions, comparisons, comparisonsExcludingPlatforms };
}

export function computeGlobalInsights(snapshot: Snapshot): GlobalInsights {
  const national = sumEvidence(snapshot.conditions).mentions;
  const nationalFamilies = families(snapshot, national);
  const regionalComposition = composition(snapshot, sumEvidence(snapshot.regions).mentions);
  const echoes = snapshot.regions.map((region) => regionalEcho(snapshot, region, nationalFamilies));
  const regionFamilies = snapshot.regions.map(({ mentions }) => families(snapshot, mentions));
  let jaccardSum = 0;
  let pairs = 0;
  for (const [index, first] of regionFamilies.entries()) {
    for (const second of regionFamilies.slice(index + 1)) {
      const { intersection, union } = setCounts(first, second);
      if (union === 0) continue;
      jaccardSum += intersection / union;
      pairs++;
    }
  }
  const { edges, nodes } = snapshot.graph;
  return {
    nationalComposition: composition(snapshot, national),
    regionalComposition,
    // The published threshold includes edges at exactly 50%.
    coMentionOver50Count: edges.filter(([a, b, shared]) => overlapRatio(shared, Math.min(nodes[a], nodes[b])) >= 0.5).length,
    coMentionTotalEdges: edges.length,
    regionalNationalEchoPct: pct(echoes.reduce((sum, region) => sum + region.nationalEchoMentions, 0), regionalComposition.totalMentions),
    zeroLocalRegionCount: echoes.filter(({ zeroLocalOnly }) => zeroLocalOnly).length,
    avgRegionPairJaccardPct: pct(jaccardSum, pairs),
  };
}

function selectionDiff(
  previous: readonly InsightCard[], current: readonly InsightCard[],
  previousPlatformPct: number | null, currentPlatformPct: number | null,
): Omit<SelectionDiff, 'mentionSetChurnPct'> {
  const oldCards = new Map(previous.map((card) => [card.id, card]));
  const newCards = new Map(current.map((card) => [card.id, card]));
  const added: CardChange[] = [];
  const kept: CardChange[] = [];
  const removed: CardChange[] = [];
  for (const { id, name, kind, mentions, trials } of current) {
    const oldCard = oldCards.get(id);
    (oldCard ? kept : added).push({
      id, name, kind, previousMentions: oldCard?.mentions ?? null, currentMentions: mentions, trials,
    });
  }
  for (const { id, name, kind, mentions, trials } of previous) {
    if (!newCards.has(id)) removed.push({ id, name, kind, previousMentions: mentions, currentMentions: null, trials });
  }
  return {
    added, removed, kept, previousPlatformPct, currentPlatformPct,
    platformPctDelta: delta(previousPlatformPct, currentPlatformPct),
  };
}

export function nextRefreshDate(weekStart: IsoDate): IsoDate {
  const date = new Date(weekStart);
  date.setUTCDate(date.getUTCDate() + 9);
  return date.toISOString().slice(0, 10);
}

export function buildEmptyWeeklyDiff(currentWeek: IsoDate): WeeklyDiff {
  return {
    schemaVersion: 1, status: 'empty', currentWeek, previousWeek: null, nextRefreshDate: nextRefreshDate(currentWeek),
    emptyReason: 'no-previous-snapshot', byCondition: {}, weeklyHistory: null,
  };
}

export function computeWeeklyDiff(previous: Snapshot, current: Snapshot): WeeklyDiff {
  const byCondition: WeeklyDiff['byCondition'] = {};
  const oldRegions = new Map(previous.regions.map((region) => [region.slug, region]));
  const newRegions = new Map(current.regions.map((region) => [region.slug, region]));
  const regionSlugs = new Set([...oldRegions.keys(), ...newRegions.keys()]);
  const mentionedIds = (evidence: Evidence) =>
    new Set(Object.keys(evidence.mentions).filter((id) => evidence.mentions[id] > 0));

  for (const conditionSlugs of conditionCombinations(current)) {
    const input = { conditionSlugs, excludePlatforms: false };
    const oldNational = sumEvidence(conditionsFor(previous, conditionSlugs));
    const newNational = sumEvidence(conditionsFor(current, conditionSlugs));
    const oldCards = selectQuotes(previous, input).cards;
    const newCards = selectQuotes(current, input).cards;
    const nationalDiff = selectionDiff(
      cardsWithEvidence(previous, oldCards, oldNational), cardsWithEvidence(current, newCards, newNational),
      composition(previous, oldNational.mentions).platformPct, composition(current, newNational.mentions).platformPct,
    );
    const { intersection, union } = setCounts(mentionedIds(oldNational), mentionedIds(newNational));
    const byRegion: WeeklyDiff['byCondition'][string]['byRegion'] = {};
    for (const regionSlug of regionSlugs) {
      const oldRegion = oldRegions.get(regionSlug);
      const newRegion = newRegions.get(regionSlug);
      const oldLocalCards = oldRegion ? selectQuotes(previous, { ...input, regionSlug }).cards : oldCards;
      const newLocalCards = newRegion ? selectQuotes(current, { ...input, regionSlug }).cards : newCards;
      if (oldLocalCards[2]?.source !== 'regional' && newLocalCards[2]?.source !== 'regional') continue;
      byRegion[regionSlug] = {
        regionSlug,
        ...selectionDiff(
          cardsWithEvidence(previous, oldLocalCards, oldNational, oldRegion),
          cardsWithEvidence(current, newLocalCards, newNational, newRegion),
          oldRegion ? composition(previous, oldRegion.mentions).platformPct : null,
          newRegion ? composition(current, newRegion.mentions).platformPct : null,
        ),
      };
    }
    byCondition[conditionKey(current, conditionSlugs)] = {
      conditionSlugs, ...nationalDiff, mentionSetChurnPct: pct(union - intersection, union), byRegion,
    };
  }
  return {
    ...buildEmptyWeeklyDiff(current.weekStart), status: 'compared', previousWeek: previous.weekStart,
    emptyReason: null, byCondition,
  };
}
