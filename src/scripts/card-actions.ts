import { fallbackMessage } from '../lib/evidence';
import { renderSheets, telephoneHref } from '../lib/render-sheets';
import { canPlace, putManualCard, replaceCard, type Card, type Slot } from '../lib/select';
import { emptyCall, finalParticle, hasCall, resolveCards, saveCard, SHEET_NAMES, SLOTS, type Stage } from '../lib/workspace';
import { note, type WorkspaceDom } from './workspace-dom';

export function bindCards(model: WorkspaceDom, actions: {
  refresh(): void; decide(slot: Slot): void; restoreConditions(): void; regionSlug(): string | null;
}) {
  const { get, all } = model;
  const stack = get('#sheet-stack');
  const selector = (slot: Slot) => `[data-card="${slot}"]`;
  function render(animate?: Slot) {
    const { snapshot, state } = model;
    const active = document.activeElement;
    const editors = all('[data-card]').map((article) => {
      const manual = article.querySelector<HTMLFormElement>('[data-card-form="manual"]');
      const phone = article.querySelector('details');
      return {
        slot: article.dataset.card,
        manual: manual && !manual.hidden ? manual.querySelector('input')?.value : undefined,
        phone: phone?.open ? phone.querySelector('input')?.value : undefined,
        focus: article.contains(active) && active instanceof HTMLElement ? active.id || active.dataset.action : undefined,
      };
    });
    stack.innerHTML = renderSheets(snapshot, state, undefined, actions.regionSlug());
    note(get('#sheet-feedback'), state.selection.regionSlug === 'other' && !state.cards[2] && state.selection.conditionSlugs.length
      ? fallbackMessage('region-unavailable') : '');
    for (const editor of editors) {
      const article = model.root.querySelector<HTMLElement>(`[data-card="${editor.slot}"]`);
      if (!article) continue;
      const manual = article.querySelector<HTMLFormElement>('[data-card-form="manual"]')!;
      if (editor.manual !== undefined) {
        manual.hidden = false;
        manual.querySelector('input')!.value = editor.manual;
        article.querySelector('[data-action="manual"]')!.setAttribute('aria-expanded', 'true');
      }
      const phone = article.querySelector('details');
      if (editor.phone !== undefined && phone) {
        phone.open = true;
        phone.querySelector('input')!.value = editor.phone;
      }
      if (editor.focus) {
        (document.getElementById(editor.focus) ??
          article.querySelector<HTMLElement>(`[data-action="${CSS.escape(editor.focus)}"]:not(:disabled)`))?.focus({ preventScroll: true });
      }
    }
    if (animate !== undefined) get(selector(animate))?.classList.add('animate-tape');
  }

  function feedback(slot: Slot, message: string) {
    const status = model.root.querySelector<HTMLElement>(`${selector(slot)} [data-card-status]`);
    if (status) note(status, message);
    model.announce(message);
  }

  function update(slot: Slot, card: Card, stage: Stage) {
    const state = model.state;
    const previous = state.cards[slot];
    const saved = saveCard(card)!;
    state.cards[slot] = saved;
    for (const id of [previous?.id, saved.id]) if (id && !state.seenIds.includes(id)) state.seenIds.push(id);
    const hadRecord = hasCall(state.calls[slot]);
    state.calls[slot] = emptyCall();
    if (state.decided === slot) {
      state.decided = null;
      state.visitDate = '';
    }
    const article = model.root.querySelector<HTMLElement>(selector(slot));
    if (article) {
      article.querySelector<HTMLElement>('[data-card-form="manual"]')!.hidden = true;
      const phone = article.querySelector('details');
      if (phone) phone.open = false;
    }
    render();
    actions.refresh();
    model.persist(stage);
    const message = `${SHEET_NAMES[slot]} 장을 ${saved.name}${finalParticle(saved.name)} 바꿨습니다.${hadRecord ? ' 그 장의 통화 기록을 지웠습니다.' : ''}`;
    model.announce(message);
    if (hadRecord && stage === 'compare') note(get('#call-policy'), `${message} 업체를 바꾸면 그 장의 기록을 지웁니다.`);
  }

  function replace(slot: Slot, stage: 'compare' | 'sheets') {
    const { state, snapshot } = model;
    const cards = resolveCards(snapshot, state);
    const edited = replaceCard(snapshot, state.selection, cards, slot, state.seenIds);
    if (edited === cards || !edited[slot]) {
      feedback(slot, '이 조건에서 고를 수 있는 곳을 모두 봤습니다.');
      return;
    }
    update(slot, edited[slot], stage);
    if (stage === 'sheets' && !stack.contains(document.activeElement)) {
      get(`${selector(slot)} [data-action="manual"]`).focus({ preventScroll: true });
    }
    if (stage === 'compare') get(`[data-compare-decide="${slot}"]`).focus({ preventScroll: true });
  }

  function add(id: string) {
    const { snapshot } = model;
    if (!Object.hasOwn(snapshot.entities, id)) {
      note(get('#sheet-feedback'), '이번 주 기록에서 이 업체를 찾지 못했습니다.');
      return;
    }
    if (!model.state.selection.conditionSlugs.length) actions.restoreConditions();
    const { state } = model;
    const entity = snapshot.entities[id];
    const cards = resolveCards(snapshot, state);
    if (state.cards.some((card) => card?.id === id || card?.family === entity.family)) {
      note(get('#sheet-feedback'), `${entity.displayName} 업체가 이미 문의처에 있습니다.`);
      return;
    }
    const candidate: Card = { source: 'manual', name: entity.displayName, family: entity.family,
      kind: entity.kind === 'exclude' || entity.kind === 'unreviewed' ? 'mover' : entity.kind, matchedId: id };
    const available = [...SLOTS].reverse().filter((slot) => canPlace(candidate, cards.filter((_, i) => i !== slot), state.selection.excludePlatforms));
    const slot = available.find((i) => !cards[i]) ?? available.find((i) => !hasCall(state.calls[i]) && state.decided !== i) ?? available[0];
    if (slot === undefined) {
      note(get('#sheet-feedback'), '현재 조건에서는 이 업체를 넣을 수 없습니다. 중개 앱 제외와 이미 고른 업체를 확인하세요.');
      return;
    }
    if ((hasCall(state.calls[slot]) || state.decided === slot) &&
      !window.confirm(`${SHEET_NAMES[slot]} 장을 바꾸면 그 장의 통화 기록과 결정을 지웁니다. 이 업체를 넣을까요?`)) return;
    update(slot, candidate, 'sheets');
    note(get('#sheet-feedback'), `${entity.displayName} 업체를 ${SHEET_NAMES[slot]} 장에 넣었습니다.`);
  }

  stack.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-action]') : null;
    const article = button?.closest<HTMLElement>('[data-card]');
    if (!button || !article) return;
    const slot = Number(article.dataset.card) as Slot;
    if (button.dataset.action === 'replace') replace(slot, 'sheets');
    if (button.dataset.action === 'decide') actions.decide(slot);
    if (button.dataset.action === 'manual') {
      const form = article.querySelector<HTMLFormElement>('[data-card-form="manual"]')!;
      form.hidden = !form.hidden;
      button.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) form.querySelector('input')!.focus();
    }
  });

  stack.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    event.preventDefault();
    const { state, snapshot } = model;
    const slot = Number(form.closest<HTMLElement>('[data-card]')!.dataset.card) as Slot;
    const input = form.querySelector('input')!;
    const value = input.value.trim();
    if (form.dataset.cardForm === 'phone') {
      if (value && !telephoneHref(value)) {
        feedback(slot, '전화번호는 숫자, 공백, 괄호, 붙임표로 적어 주세요.');
        return;
      }
      state.calls[slot].phone = value;
      model.persist('sheets');
      render();
      if (value) get(`${selector(slot)} a[href^="tel:"]`).focus({ preventScroll: true });
      else get(`${selector(slot)} summary`).focus({ preventScroll: true });
      model.announce(value ? '전화번호를 적어 두었습니다.' : '전화번호를 지웠습니다.');
      return;
    }
    const cards = resolveCards(snapshot, state);
    const edited = putManualCard(snapshot, state.selection, cards, slot, value);
    const candidate = edited[slot];
    if (!value || edited === cards || !candidate) {
      feedback(slot, value ? '같은 업체나 브랜드가 이미 있거나, 현재 조건에서 제외된 업체입니다.' : '업체 이름을 입력하세요.');
      input.focus();
      return;
    }
    if (state.cards[slot] && saveCard(candidate)?.family === state.cards[slot]?.family) {
      feedback(slot, '이 장에 이미 들어 있는 업체입니다.');
      return;
    }
    update(slot, candidate, 'sheets');
    get(`${selector(slot)} [data-action="manual"]`).focus({ preventScroll: true });
  });
  return { render, replace, add };
}
