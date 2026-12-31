import { z } from 'zod';
import { kindSchema, type Snapshot } from './schema';
import { canPlace, replacementCandidates, type Card, type Cards, type SelectionInput } from './select';
import { parseWon } from './quote';

export const SLOTS = [0, 1, 2] as const;
export const SHEET_NAMES = ['첫 번째', '두 번째', '세 번째'] as const;
export const STAGES = ['conditions', 'sheets', 'request', 'compare', 'decision'] as const;
export const STORAGE_KEY = 'quote3.v1';
export const LARGE_ITEMS = ['냉장고', '세탁기', '피아노', '에어컨 이전', '침대'] as const;

const selectionSchema = z.object({
  conditionSlugs: z.array(z.string()).max(2),
  regionSlug: z.string().nullable(),
  excludePlatforms: z.boolean(),
});
const savedCardSchema = z.object({
  id: z.string().nullable(),
  name: z.string().min(1),
  family: z.string(),
  kind: kindSchema,
  source: z.enum(['manual', 'national', 'regional']),
  questions: z.array(z.string()).max(2),
  fallback: z.enum(['no-region-selected', 'region-unavailable', 'no-eligible-regional-mover', 'regional-options-exhausted']).optional(),
});
const requestSchema = z.object({
  date: z.string(), origin: z.string(), destination: z.string(), sizePyeong: z.string(),
  originFloor: z.string(), destinationFloor: z.string(), originElevator: z.boolean(), destinationElevator: z.boolean(),
  largeItems: z.array(z.enum(LARGE_ITEMS)), notes: z.string(),
});
const callSchema = z.object({
  baseAmount: z.string(), additionalAmount: z.string(), noExtra: z.boolean(), extras: z.string(), crew: z.string(),
  truck: z.string(), insurance: z.string(), visit: z.string(), unreachable: z.boolean(), phone: z.string(),
});
const slotSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const stateSchema = z.object({
  version: z.literal(1),
  selection: selectionSchema,
  cards: z.tuple([savedCardSchema.nullable(), savedCardSchema.nullable(), savedCardSchema.nullable()]),
  seenIds: z.array(z.string()),
  request: requestSchema,
  text: z.string(),
  editedText: z.boolean(),
  calls: z.tuple([callSchema, callSchema, callSchema]),
  decided: slotSchema.nullable(),
  visitDate: z.string(),
  stage: z.enum(STAGES),
  savedWeekStart: z.iso.date().optional(),
  savedCardIds: z.array(z.string()).optional(),
});

export type Selection = z.infer<typeof selectionSchema>;
export type SavedCard = z.infer<typeof savedCardSchema>;
export type WorkspaceState = z.infer<typeof stateSchema>;
export type Call = z.infer<typeof callSchema>;
export type Stage = WorkspaceState['stage'];

export function emptyCall(): Call {
  return { baseAmount: '', additionalAmount: '', noExtra: false, extras: '', crew: '', truck: '',
    insurance: '', visit: '', unreachable: false, phone: '' };
}

export function saveCard(card: Card | null): SavedCard | null {
  if (!card) return null;
  if (card.source === 'manual') {
    return { id: card.matchedId ?? null, name: card.name, family: card.family, kind: card.kind,
      source: 'manual', questions: [] };
  }
  return { id: card.id, name: card.entity.displayName, family: card.entity.family, kind: card.entity.kind,
    source: card.source, questions: card.evidence.map(({ slug }) => slug), fallback: card.fallbackReason };
}

export function initialState(selection: Selection, cards: Cards): WorkspaceState {
  const saved = SLOTS.map((slot) => saveCard(cards[slot])) as WorkspaceState['cards'];
  return {
    version: 1, selection, cards: saved, seenIds: saved.flatMap((card) => card?.id ? [card.id] : []),
    request: { date: '', origin: '', destination: '', sizePyeong: '', originFloor: '', destinationFloor: '',
      originElevator: false, destinationElevator: false, largeItems: [], notes: '' },
    text: '', editedText: false, calls: [emptyCall(), emptyCall(), emptyCall()], decided: null,
    visitDate: '', stage: 'conditions',
  };
}

function syncSavedCard(saved: SavedCard, card: Card): SavedCard {
  if (card.source !== 'manual') return saveCard(card)!;
  return { ...saved, family: card.family, kind: card.kind };
}

export function restoreState(serialized: string | null, snapshot?: Snapshot): WorkspaceState | null {
  if (!serialized) return null;
  try {
    const parsed = stateSchema.safeParse(JSON.parse(serialized));
    if (!parsed.success) return null;
    const state = parsed.data;
    if (state.decided !== null && !state.cards[state.decided]) state.decided = null;
    return snapshot ? reconcileState(snapshot, state) : state;
  } catch {
    return null;
  }
}

export function resolveCard(snapshot: Snapshot, saved: SavedCard | null): Card | null {
  if (!saved) return null;
  const id = saved.id;
  const entity = id && Object.hasOwn(snapshot.entities, id) ? snapshot.entities[id] : null;
  const manual: Card = { source: 'manual', name: saved.name, family: entity?.family ?? saved.family,
    kind: (entity?.kind === 'exclude' || entity?.kind === 'unreviewed') && saved.source === 'manual' ? saved.kind : entity?.kind ?? saved.kind, matchedId: id ?? undefined };
  if (saved.source === 'manual' || !id || !entity) return manual;
  const questions = saved.source === 'national'
    ? snapshot.conditions
    : snapshot.regions.map((region) => ({ ...region, slug: region.questionSlug }));
  const evidence = questions.filter(({ slug }) => saved.questions.includes(slug)).map(({slug, question, trials, mentions}) =>
    ({ slug, question, trials, mentions: mentions[id] ?? 0 }));
  if (!evidence.length) return manual;
  const mentions = evidence.reduce((sum, row) => sum + row.mentions, 0);
  const fit = (mentions + 1) / (evidence.reduce((sum, row) => sum + row.trials, 0) + 6);
  return { id, source: saved.source, entity, evidence, mentions, fit, priority: fit, fallbackReason: saved.fallback };
}

export function resolveCards(snapshot: Snapshot, state: WorkspaceState): Cards {
  const resolved: [Card | null, Card | null, Card | null] = [
    resolveCard(snapshot, state.cards[0]),
    resolveCard(snapshot, state.cards[1]),
    resolveCard(snapshot, state.cards[2]),
  ];
  let hasPlatform = false;
  for (const slot of SLOTS) {
    const card = resolved[slot];
    if (!card) continue;
    const kind = card.source === 'manual' ? card.kind : card.entity.kind;
    if (kind === 'platform') {
      if (state.selection.excludePlatforms || hasPlatform) {
        resolved[slot] = null;
      } else {
        hasPlatform = true;
      }
    }
  }
  return resolved;
}

export function reconcileState(snapshot: Snapshot, state: WorkspaceState): WorkspaceState {
  const resolved = resolveCards(snapshot, state);
  const cards = SLOTS.map((slot) => {
    const card = resolved[slot];
    const saved = state.cards[slot];
    if (!card || !saved) return null;
    return syncSavedCard(saved, card);
  }) as WorkspaceState['cards'];
  const calls = SLOTS.map((slot) => (cards[slot] ? state.calls[slot] : emptyCall())) as WorkspaceState['calls'];
  const decided = state.decided !== null && cards[state.decided] ? state.decided : null;
  const visitDate = decided !== null ? state.visitDate : '';
  return { ...state, cards, calls, decided, visitDate };
}

export function hasCall(call: Call) {
  return Object.values(call).some(Boolean);
}

export function applySelection(snapshot: Snapshot, state: WorkspaceState, selection: Selection, keep: boolean) {
  const kept = SLOTS.map((slot) => keep && !!state.cards[slot] && (hasCall(state.calls[slot]) || state.decided === slot));
  const cards: [Card | null, Card | null, Card | null] = [
    kept[0] ? resolveCard(snapshot, state.cards[0]) : null,
    kept[1] ? resolveCard(snapshot, state.cards[1]) : null,
    kept[2] ? resolveCard(snapshot, state.cards[2]) : null,
  ];
  // 견적을 유지한 장도 중개 앱 제외 조건을 따릅니다.
  for (const slot of SLOTS) {
    const card = cards[slot];
    if (card && !canPlace(card, cards.slice(0, slot), selection.excludePlatforms)) {
      kept[slot] = false;
      cards[slot] = null;
    }
  }
  const next = initialState(selection, cards);
  for (const slot of SLOTS) {
    if (kept[slot]) next.cards[slot] = syncSavedCard(state.cards[slot]!, cards[slot]!);
    else {
      cards[slot] = replacementCandidates(snapshot, selection, cards, slot)[0] ?? null;
      next.cards[slot] = saveCard(cards[slot]);
    }
  }
  next.seenIds = next.cards.flatMap((card) => card?.id ? [card.id] : []);
  return { ...state, selection, cards: next.cards, seenIds: next.seenIds,
    calls: SLOTS.map((slot) => kept[slot] ? state.calls[slot] : emptyCall()) as WorkspaceState['calls'],
    decided: state.decided !== null && kept[state.decided] ? state.decided : null,
    visitDate: state.decided !== null && kept[state.decided] ? state.visitDate : '' };
}

export function regionGroups(regions: Snapshot['regions']) {
  const groups = new Map<string, Snapshot['regions']>();
  for (const region of regions) {
    const group = /(?:광역시|특별시|특별자치시)$/.test(region.province) ? '광역시' : region.province;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(region);
  }
  return [...groups].sort(([a], [b]) => a === '광역시' ? -1 : b === '광역시' ? 1 : a.localeCompare(b, 'ko'))
    .map(([name, items]) => [name, items.sort((a, b) => a.name.localeCompare(b.name, 'ko'))] as const);
}

export function formatWon(value: number | null) {
  return value === null ? '아직 없음' : `${value.toLocaleString('ko-KR')}원`;
}

export function formatMoneyInput(value: string, cursor: number) {
  const digits = value.replace(/\D/g, '').slice(0, 15);
  const before = value.slice(0, cursor).replace(/\D/g, '').length;
  const amount = parseWon(digits);
  const text = amount === null ? '' : amount.toLocaleString('ko-KR');
  const target = Math.max(0, Math.min(text.replace(/\D/g, '').length, before - (digits.length - String(amount ?? '').length)));
  let caret = 0;
  for (let count = 0; caret < text.length && count < target; caret++) if (/\d/.test(text[caret])) count++;
  return { text, caret };
}

export function finalParticle(name: string) {
  const last = name.trim().normalize('NFC').at(-1) ?? '';
  const code = last.charCodeAt(0) - 0xac00;
  const batchim = code >= 0 && code < 11172 ? code % 28 : 0;
  return batchim === 0 || batchim === 8 ? '로' : '으로';
}

export function callAmounts(call: Call) {
  return { baseAmount: call.baseAmount, additionalAmount: call.noExtra ? '없음' : call.additionalAmount };
}

export function sameSelection(a: SelectionInput, b: SelectionInput) {
  return a.regionSlug === b.regionSlug && a.excludePlatforms === b.excludePlatforms &&
    a.conditionSlugs.length === b.conditionSlugs.length && a.conditionSlugs.every((slug, i) => slug === b.conditionSlugs[i]);
}
