import { isCandidateKind, type Snapshot, type SnapshotEntity } from './schema';

export type SelectionInput = {
  conditionSlugs: readonly string[];
  regionSlug?: string | null;
  excludePlatforms?: boolean;
};
export type FallbackReason = 'no-region-selected' | 'region-unavailable' | 'no-eligible-regional-mover' | 'regional-options-exhausted';

export type EvidenceCounts = {
  slug: string;
  question: string;
  trials: number;
  mentions: number;
};

export type CandidateCard = {
  source: 'national' | 'regional';
  id: string;
  entity: SnapshotEntity;
  evidence: EvidenceCounts[];
  fit: number;
  mentions: number;
  priority: number;
  fallbackReason?: FallbackReason;
};
export type ManualCard = {
  source: 'manual';
  name: string;
  family: string;
  kind: SnapshotEntity['kind'];
  matchedId?: string;
};
export type Card = CandidateCard | ManualCard;
export type Slot = 0 | 1 | 2;
export type Cards = readonly [Card | null, Card | null, Card | null];

const SLOTS = [0, 1, 2] as const;
export const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const byFit = (a: CandidateCard, b: CandidateCard) =>
  b.fit - a.fit || b.mentions - a.mentions || compareId(a.id, b.id);
const byPriority = (a: CandidateCard, b: CandidateCard) => b.priority - a.priority || byFit(a, b);

function kind(card: Card) {
  return card.source === 'manual' ? card.kind : card.entity.kind;
}

function family(card: Card) {
  return card.source === 'manual' ? card.family : card.entity.family;
}

function cardId(card: Card) {
  return card.source === 'manual' ? card.matchedId : card.id;
}

export function canPlace(candidate: Card, others: readonly (Card | null)[], excludePlatforms = false) {
  if (!isCandidateKind(kind(candidate)) || (kind(candidate) === 'platform' && excludePlatforms)) return false;
  return others.every((other) => !other || (
    family(candidate) !== family(other) &&
    (kind(candidate) !== 'platform' || kind(other) !== 'platform')
  ));
}

export function sharedAnswers(graph: Snapshot['graph'], a: string, b: string) {
  if (!Object.hasOwn(graph.nodes, a) || !Object.hasOwn(graph.nodes, b)) return null;
  const smaller = Math.min(graph.nodes[a], graph.nodes[b]);
  const shared = graph.edges.find(([left, right]) => (left === a && right === b) || (left === b && right === a))?.[2] ?? 0;
  return { shared, smaller };
}

export function overlap(graph: Snapshot['graph'], a: string, b: string): number {
  const counts = sharedAnswers(graph, a, b);
  if (!counts) return 0.5;
  return counts.smaller > 0 ? Math.min(1, Math.max(0, counts.shared / counts.smaller)) : 0;
}

function makeCandidate(
  snapshot: Pick<Snapshot, 'entities'>,
  id: string,
  source: CandidateCard['source'],
  evidence: EvidenceCounts[],
): CandidateCard {
  const mentions = evidence.reduce((sum, value) => sum + value.mentions, 0);
  const trials = evidence.reduce((sum, value) => sum + value.trials, 0);
  const fit = trials + 6 > 0 ? (mentions + 1) / (trials + 6) : 0;
  return { source, id, entity: snapshot.entities[id], evidence, fit, mentions, priority: fit };
}

export function regionalCandidates(
  snapshot: Pick<Snapshot, 'entities'>,
  region: Snapshot['regions'][number] | undefined,
): CandidateCard[] {
  if (!region) return [];
  return Object.entries(region.mentions)
    .filter(([id, mentions]) =>
      Number.isFinite(mentions) &&
      mentions >= 2 &&
      Object.hasOwn(snapshot.entities, id) &&
      isCandidateKind(snapshot.entities[id].kind),
    )
    .map(([id, mentions]) => makeCandidate(snapshot, id, 'regional', [{
      slug: region.questionSlug, question: region.question, trials: region.trials, mentions,
    }]))
    .sort(byFit);
}

function createSelection(snapshot: Snapshot, input: SelectionInput) {
  const requested = new Set(input.conditionSlugs.slice(0, 2));
  const conditions = snapshot.conditions.filter(({ slug }) => requested.has(slug));
  const ids = new Set(conditions.flatMap(({ mentions }) => Object.keys(mentions)));
  const eligible = [...ids].filter((id) => snapshot.entities[id] && isCandidateKind(snapshot.entities[id].kind))
    .map((id) => makeCandidate(snapshot, id, 'national', conditions.map(({ slug, question, trials, mentions }) => ({
      slug, question, trials, mentions: mentions[id] ?? 0,
    }))));
  const threshold = eligible.filter(({ mentions }) => mentions >= 2).length < 5 ? 1 : 2;
  const national = eligible.filter(({ mentions }) => mentions >= threshold).sort(byFit);
  const region = snapshot.regions.find(({ slug }) => slug === input.regionSlug);
  const regional = regionalCandidates(snapshot, region);

  function rankingsFor(slot: Slot, cards: Cards): CandidateCard[] {
    if (conditions.length === 0) return [];
    const others = cards.filter((_, index) => slot !== index);
    const allowed = (candidate: Card) => canPlace(candidate, others, input.excludePlatforms);
    const nationalEligible = national.filter(allowed);
    if (slot === 0) return nationalEligible;

    const anchors = cards.slice(0, slot).filter((card): card is Card => card !== null);
    const nationallyRanked = nationalEligible.slice(0, slot === 1 ? 10 : 15).map((candidate) => {
      const strongest = Math.max(0, ...anchors.map((other) => {
        const id = cardId(other);
        return id ? overlap(snapshot.graph, id, candidate.id) : 0.5;
      }));
      return { ...candidate, priority: candidate.fit * (1 - 0.6 * strongest) };
    }).sort(byPriority);

    if (slot === 1) return nationallyRanked;
    const local = regional.filter(allowed);
    let fallbackReason: FallbackReason = 'no-region-selected';
    if (input.regionSlug) fallbackReason = 'region-unavailable';
    if (region) fallbackReason = local.length ? 'regional-options-exhausted' : 'no-eligible-regional-mover';
    return [
      ...local,
      ...nationallyRanked.map((candidate): CandidateCard => ({ ...candidate, fallbackReason })),
    ];
  }

  return { rankingsFor };
}

export function selectQuotes(snapshot: Snapshot, input: SelectionInput) {
  const selection = createSelection(snapshot, input);
  const cards: [Card | null, Card | null, Card | null] = [null, null, null];
  for (const slot of SLOTS) cards[slot] = selection.rankingsFor(slot, cards)[0] ?? null;
  return {
    cards,
    rankings: [
      selection.rankingsFor(0, cards), selection.rankingsFor(1, cards), selection.rankingsFor(2, cards),
    ] as const,
    fallbackReason: cards[2]?.source === 'national' ? cards[2].fallbackReason : undefined,
  };
}

export function replacementCandidates(snapshot: Snapshot, input: SelectionInput, cards: Cards, slot: Slot) {
  return createSelection(snapshot, input).rankingsFor(slot, cards);
}

export function replaceCard(
  snapshot: Snapshot,
  input: SelectionInput,
  cards: Cards,
  slot: Slot,
  seenIds: readonly string[] = [],
): Cards {
  const candidate = replacementCandidates(snapshot, input, cards, slot)
    .find(({ id }) => (!cards[slot] || id !== cardId(cards[slot])) && !seenIds.includes(id));
  if (!candidate) return cards;
  const next: [Card | null, Card | null, Card | null] = [...cards];
  next[slot] = candidate;
  return next;
}

export function putManualCard(
  snapshot: Snapshot, input: SelectionInput, cards: Cards, slot: Slot, value: string,
): Cards {
  const name = value.trim();
  if (!name) return cards;
  const nameKey = (text: string) => text.normalize('NFKC').replace(/[\s()]/gu, '').toLowerCase();
  const normalized = nameKey(name);
  if (!normalized) return cards;
  const matched = Object.entries(snapshot.entities).find(([, entity]) =>
    [entity.name, entity.displayName].some((label) => nameKey(label) === normalized));
  const candidate: ManualCard = {
    source: 'manual',
    name,
    family: matched?.[1].family ?? normalized,
    kind: matched?.[1].kind === 'unreviewed' ? 'mover' : matched?.[1].kind ?? 'mover',
    matchedId: matched?.[0],
  };
  if (!canPlace(candidate, cards.filter((_, index) => index !== slot), input.excludePlatforms)) return cards;
  const next: [Card | null, Card | null, Card | null] = [...cards];
  next[slot] = candidate;
  return next;
}
