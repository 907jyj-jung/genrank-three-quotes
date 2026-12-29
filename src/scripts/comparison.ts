import { compareQuotes } from '../lib/quote';
import { replaceCard, type Slot } from '../lib/select';
import { callAmounts, formatMoneyInput, formatWon, hasCall, resolveCards, SHEET_NAMES, SLOTS, type Call } from '../lib/workspace';
import { note, type WorkspaceDom } from './workspace-dom';

export function bindComparison(model: WorkspaceDom, actions: { replace(slot: Slot): void; decide(slot: Slot): void }) {
  const { get, all } = model;
  const inputs = all<HTMLInputElement | HTMLSelectElement>('[data-call]');
  const controls = all('[data-control]');
  function layout(desktop: boolean) {
    for (const control of controls) {
      const target = desktop ? 'desktop' : 'mobile';
      get(`[data-${target}-cell="${control.dataset.control}"]`).append(control);
    }
  }

  function render(sync = false) {
    const { snapshot, state } = model;
    const { rows, warning } = compareQuotes(state.calls.map(callAmounts));
    get('#compare-empty').hidden = state.calls.some(hasCall);
    note(get('#compare-warning'), warning ?? '');
    const cards = resolveCards(snapshot, state);
    for (const slot of SLOTS) {
      const name = state.cards[slot]?.name ?? `${SHEET_NAMES[slot]} 장 비어 있음`;
      for (const label of all(`[data-compare-name="${slot}"]`)) label.textContent = name;
      const { total, difference } = rows[slot];
      for (const result of all(`[data-total="${slot}"]`)) {
        result.textContent = formatWon(total);
        if (difference !== null && difference > 0) {
          const detail = document.createElement('span');
          detail.className = 'small';
          detail.textContent = `가장 낮은 금액보다 ${formatWon(difference)} 높습니다`;
          result.append(detail);
        }
      }
      const call = state.calls[slot];
      const other = get<HTMLButtonElement>(`[data-compare-replace="${slot}"]`);
      other.hidden = !call.unreachable;
      other.disabled = !state.cards[slot] || (call.unreachable && replaceCard(snapshot, state.selection, cards, slot, state.seenIds) === cards);
      get(`[data-compare-exhausted="${slot}"]`).hidden = other.hidden || !other.disabled || !state.cards[slot];
      const decide = get<HTMLButtonElement>(`[data-compare-decide="${slot}"]`);
      decide.disabled = !state.cards[slot] || state.decided === slot;
      decide.textContent = state.decided === slot ? '정한 업체' : '이 업체로 정하기';
      decide.setAttribute('aria-label', `${name} ${decide.textContent}`);
    }
    for (const input of inputs) {
      const slot = Number(input.dataset.slot) as Slot;
      const key = input.dataset.call as keyof Call;
      input.disabled = !state.cards[slot] || (key === 'additionalAmount' && state.calls[slot].noExtra);
      if (!sync) continue;
      if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = Boolean(state.calls[slot][key]);
      else input.value = key === 'additionalAmount' && state.calls[slot].noExtra ? '' : String(state.calls[slot][key]);
    }
  }

  get('#compare').addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) || !input.dataset.call) return;
    const slot = Number(input.dataset.slot) as Slot;
    const call = model.state.calls[slot];
    const key = input.dataset.call as Exclude<keyof Call, 'phone'>;
    if ((key === 'baseAmount' || key === 'additionalAmount') && input instanceof HTMLInputElement) {
      const result = formatMoneyInput(input.value, input.selectionStart ?? input.value.length);
      input.value = call[key] = result.text;
      input.setSelectionRange(result.caret, result.caret);
    } else if (key === 'noExtra' || key === 'unreachable') {
      call[key] = (input as HTMLInputElement).checked;
    } else if (key === 'crew') {
      input.value = call.crew = input.value.replace(/\D/g, '');
    } else call[key] = input.value;
    render(key === 'noExtra');
    model.persist('compare');
  });

  get('#compare').addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
    if (button?.dataset.compareDecide !== undefined) actions.decide(Number(button.dataset.compareDecide) as Slot);
    if (button?.dataset.compareReplace !== undefined) actions.replace(Number(button.dataset.compareReplace) as Slot);
  });
  return { layout, render };
}
