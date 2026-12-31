import type { Snapshot } from './schema';
import { sharedAnswers, type Card, type FallbackReason, type Slot } from './select';

const fallbackCopy: Record<FallbackReason, string> = {
  'no-region-selected': '출발 지역을 고르면 지역 기록에서 세 번째 문의처를 찾습니다.',
  'region-unavailable': '이 지역은 GenRank.com이 이사업체를 따로 측정하지 않습니다. 세 곳 모두 전국 기록에서 골랐습니다.',
  'no-eligible-regional-mover': '이 지역에서 조건에 맞는 문의처를 찾지 못해 세 번째도 전국 기록에서 골랐습니다.',
  'regional-options-exhausted': '지역에서 바꿀 수 있는 곳을 모두 봐서 전국 기록에서 골랐습니다.',
};

export function fallbackMessage(reason: FallbackReason) {
  return fallbackCopy[reason];
}

export const SHEET_OVERLAP_SENTENCE = '앞의 두 곳과 겹침이 상대적으로 낮은 곳입니다.';

export function evidenceSentences(card: Card, slot: Slot, graph: Snapshot['graph'], first?: Card | null): string[] {
  if (card.source === 'manual') return ['직접 넣은 업체'];
  const questions = card.evidence.map(({ question }) => `‘${question}’`).join(' 및 ');
  const trials = card.evidence.reduce((sum, value) => sum + value.trials, 0);
  const base = card.evidence.length > 1
    ? `${questions} 두 질문의 최근 4주 답변을 합친 ${trials}개 중 ${card.mentions}개에서 이름이 나왔습니다.`
    : `${questions}에 대한 최근 4주 답변 ${trials}개 중 ${card.mentions}개에서 이름이 나왔습니다.`;
  if (slot === 2 && card.source === 'national') {
    return [SHEET_OVERLAP_SENTENCE, base];
  }
  if (slot !== 1 || !first) return [base];
  const firstId = first.source === 'manual' ? first.matchedId : first.id;
  const name = first.source === 'manual' ? first.name : first.entity.displayName;
  const syllable = name.normalize('NFC').trim().slice(-1).charCodeAt(0) - 0xac00;
  const particle = syllable >= 0 && syllable < 11172 && syllable % 28 ? '과' : '와';
  const shared = firstId ? sharedAnswers(graph, firstId, card.id) : null;
  if (!shared) return [base, `‘${name}’${particle} 함께 나온 횟수는 공동 언급 기록에서 확인할 수 없습니다.`];
  return [base, `‘${name}’${particle} 같은 답변에 함께 나온 적이 ${shared.shared}번입니다(${shared.smaller}번 중).`];
}
