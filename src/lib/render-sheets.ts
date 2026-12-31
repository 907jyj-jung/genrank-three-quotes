import { evidenceSentences, fallbackMessage } from './evidence';
import { entityLink, mapLink, questionLink, withBase } from './links';
import { emptyResultNotice } from './reliability';
import { moverKeys } from './routes';
import { httpUrl, type Snapshot } from './schema';
import { replaceCard, type Slot } from './select';
import { SHEET_NAMES, SLOTS, resolveCards, type WorkspaceState } from './workspace';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// 공통 HTML 렌더러의 텍스트와 속성은 같은 이스케이프를 거칩니다.
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => escapes[character]);
}

export function telephoneHref(value: string) {
  if (!/^[+\d\s().-]+$/.test(value)) return null;
  const normalized = value.replace(/[\s().-]/g, '');
  return /^\+?\d{3,20}$/.test(normalized) ? `tel:${normalized}` : null;
}

const external = (href: string, text: string) =>
  `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;

const manualButton = (slot: Slot) =>
  `<button type="button" class="button" data-action="manual" aria-controls="manual-${slot}" aria-expanded="false">직접 넣기</button>`;

const manualForm = (slot: Slot) => `<form id="manual-${slot}" data-card-form="manual" class="inline-form" hidden>
  <label for="manual-name-${slot}">업체 이름</label>
  <div class="inline-actions"><input id="manual-name-${slot}" name="name" maxlength="100" required /><button type="submit" class="button primary">넣기</button></div>
</form>`;

export function renderSheets(snapshot: Snapshot, state: WorkspaceState, base?: string, regionSlug = state.selection.regionSlug) {
  const cards = resolveCards(snapshot, state);
  const region = regionSlug && regionSlug !== 'other' ? snapshot.regions.find(({ slug }) => slug === regionSlug) : undefined;
  if (!state.selection.conditionSlugs.length || cards.every((card) => !card)) {
    const notice = `<p id="sheet-empty-state" class="sheet empty-sheet" role="status">${escapeHtml(emptyResultNotice(state.selection.conditionSlugs.length, state.selection.excludePlatforms, Boolean(region)))}</p>`;
    if (!state.selection.conditionSlugs.length) return notice;
    return `${notice}<div class="inline-form" data-card="0">${manualButton(0)}${manualForm(0)}
      <p class="field-error card-status" data-card-status hidden></p></div>`;
  }
  const keys = moverKeys(snapshot.entities);
  return SLOTS.map((slot) => {
    const card = cards[slot];
    const saved = state.cards[slot];
    const label = SHEET_NAMES[slot];
    const name = card?.source === 'manual' ? card.name : card?.entity.displayName ?? '비어 있는 장';
    const e = escapeHtml;
    const safeName = e(name);
    const known = saved?.id && Object.hasOwn(snapshot.entities, saved.id) ? snapshot.entities[saved.id] : null;
    const missing = !!saved?.id && !known;
    const mappedKey = saved?.id ? keys.get(saved.id) : null;
    const exhausted = !!card && replaceCard(snapshot, state.selection, cards, slot, state.seenIds) === cards;
    const number = state.calls[slot].phone;
    const phone = telephoneHref(number);
    const evidenceCard = card?.source === 'regional' && !card.evidence.every(({ slug }) => slug === region?.questionSlug)
      ? null : card;
    const links = known
      ? [...(evidenceCard && evidenceCard.source !== 'manual' ? evidenceCard.evidence.map(({ slug }, index, all) =>
          external(questionLink(slug), all.length > 1 ? `GenRank 질문 ${index + 1}` : 'GenRank 질문')) : []),
        external(entityLink(known.slug), known.slug ? 'GenRank 업체 원본' : 'GenRank 카테고리'),
        ...(mappedKey ? [`<a href="${e(withBase(`mover/${mappedKey}/`, base))}">업체 기록</a>`] : [])].join('')
      : '';
    const website = httpUrl(known?.website);
    const displayCard = evidenceCard && evidenceCard.source !== 'manual' ? {
      ...evidenceCard,
      evidence: evidenceCard.evidence.map((row) => ({
        ...row, question: region?.questionSlug === row.slug ? `${region.name} 이사`
          : snapshot.conditions.find(({ slug }) => slug === row.slug)?.label ?? '이사',
      })),
    } : evidenceCard;
    const evidence = displayCard && saved && (!missing || saved.source === 'manual')
      ? evidenceSentences(displayCard, slot, snapshot.graph, cards[0]).map((sentence) => `<p>${e(sentence)}</p>`).join('')
      : '';
    const fallback = card && card.source !== 'manual' && card.fallbackReason
      ? `<p class="fallback-note">${e(fallbackMessage(card.fallbackReason))}</p>` : '';
    const cardKind = card ? (card.source === 'manual' ? card.kind : card.entity.kind) : null;
    return `<article class="sheet quote-sheet" data-card="${slot}" aria-labelledby="sheet-name-${slot}">
      ${state.decided === slot ? '<p class="decision-tape">정한 업체</p>' : ''}
      <div class="sheet-heading">
        <p class="sheet-order">${label}</p>
        ${card ? `<p class="sheet-kind">${cardKind === 'platform' ? '견적을 여러 업체에 이어 주는 곳' : '이사업체'}</p>` : ''}
        <h3 id="sheet-name-${slot}">${safeName}</h3>
      </div>
      ${card ? `<div class="sheet-evidence">${evidence}
          ${missing ? '<p>이번 주 기록에는 없는 업체입니다</p>' : ''}
          ${fallback}
        </div>
        ${links ? `<div class="sheet-sources">
          <time datetime="${e(snapshot.weekStart)}">${e(snapshot.weekStart)} 주 측정</time>
          <div class="inline-actions">${links}</div>
        </div>` : ''}`
        : '<p>고른 조건에 해당하는 남은 문의처가 없습니다. 아는 업체를 넣거나 조건을 넓혀 보세요.</p>'}
      <div class="sheet-tools">
        ${card ? `<div class="inline-actions sheet-contact">
          ${website ? external(website, '웹사이트') : ''}
          ${external(mapLink(name, region?.name), '지도에서 찾기')}
          ${phone ? `<a href="${phone}">전화 걸기</a>` : ''}
          <details class="phone-editor">
            <summary>${phone ? '번호 수정' : '전화번호 적기'}</summary>
            <form data-card-form="phone" class="inline-form">
              <label for="phone-${slot}">전화번호</label>
              <div class="inline-actions">
                <input id="phone-${slot}" name="phone" type="tel" maxlength="32" value="${e(number)}" />
                <button type="submit" class="button">번호 저장</button>
              </div>
            </form>
          </details>
        </div>` : ''}
        <div class="inline-actions sheet-actions">
          ${card ? `<button type="button" class="button" data-action="replace"${exhausted ? ' disabled' : ''}>업체 바꾸기</button>` : ''}
          ${manualButton(slot)}
          ${card ? (state.decided !== slot ? '<button type="button" class="button" data-action="decide">이 업체로 정하기</button>' : '<a class="button" href="#decision" data-decision-link>결정 내용 보기</a>') : ''}
        </div>
        ${exhausted ? '<p class="small">이 조건에서 고를 수 있는 곳을 모두 봤습니다.</p>' : ''}
        ${manualForm(slot)}
      </div>
      <p class="field-error card-status" data-card-status hidden></p>
    </article>`;
  }).join('');
}
