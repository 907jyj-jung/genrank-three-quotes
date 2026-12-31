import { createMoveCalendar } from '../lib/calendar';
import { compareQuotes } from '../lib/quote';
import { callAmounts, finalParticle, SHEET_NAMES, SLOTS } from '../lib/workspace';
import { downloadBlob, saveResultImage } from './result-image';
import { bindDateInput, note, type WorkspaceDom } from './workspace-dom';

export function bindDecision(model: WorkspaceDom, cancel: () => void) {
  const { get } = model;
  const visitDate = get<HTMLInputElement>('#visit-date');
  const setVisitDate = bindDateInput(visitDate);
  const visitButton = get<HTMLButtonElement>('#calendar-visit');
  const feedback = get('#decision-feedback');
  function render() {
    const state = model.state;
    const card = state.decided === null ? null : state.cards[state.decided];
    get('#decision-empty').hidden = !!card;
    get('#decision-tools').hidden = !card;
    if (card) get('#decision-result').textContent = `${card.name}${finalParticle(card.name)} 정했습니다.`;
    setVisitDate(state.visitDate);
    visitButton.disabled = !visitDate.value;
    get('#date-warning').hidden = true;
    note(feedback, '');
  }

  function calendar(visit: boolean) {
    const { state } = model;
    const slot = state.decided;
    if (slot === null || !state.cards[slot]) return;
    const date = visit ? visitDate.value : state.request.date;
    if (!date) {
      get('#date-warning').hidden = false;
      model.announce('요청서의 이사 날짜를 채우세요.');
      return;
    }
    try {
      const name = state.cards[slot].name;
      const uid = `${visit ? 'visit' : 'move'}-${date}-${encodeURIComponent(name)}@quote3`;
      const total = compareQuotes(state.calls.map(callAmounts)).rows[slot].total;
      const text = createMoveCalendar({ date, moverName: name, total, phone: state.calls[slot].phone, uid, stamp: new Date(), visit });
      downloadBlob(new Blob([text], { type: 'text/calendar;charset=utf-8' }), visit ? '방문-견적.ics' : '이사.ics');
    } catch {
      note(feedback, '캘린더에 저장할 날짜를 확인해 주세요.');
    }
  }

  get('#calendar-move').addEventListener('click', () => calendar(false));
  visitButton.addEventListener('click', () => calendar(true));
  visitDate.addEventListener('input', () => {
    model.state.visitDate = visitDate.value;
    visitButton.disabled = !visitDate.value;
    model.persist('decision');
  });
  get<HTMLButtonElement>('#save-image').addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const { state, snapshot } = model;
    button.disabled = true;
    const { rows } = compareQuotes(state.calls.map(callAmounts));
    try {
      await saveResultImage(SLOTS.map((slot) => ({
        name: state.cards[slot]?.name ?? `${SHEET_NAMES[slot]} 장 비어 있음`,
        total: rows[slot].total, crew: state.calls[slot].crew, extras: state.calls[slot].extras,
        chosen: state.decided === slot,
      })), snapshot.weekStart);
      note(feedback, '비교 결과 이미지를 저장했습니다.');
    } catch {
      note(feedback, '이미지를 저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      button.disabled = false;
    }
    model.announce(feedback.textContent!);
  });
  get('#decision-cancel').addEventListener('click', cancel);
  return render;
}
