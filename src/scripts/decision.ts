import { canAddRecheckReminder, createMoveCalendar } from '../lib/calendar';
import { compareQuotes } from '../lib/quote';
import {
  failActionState,
  idleActionState,
  startActionState,
  succeedActionState,
  type ActionFeedbackState,
} from '../lib/reliability';
import { callAmounts, finalParticle, SHEET_NAMES, SLOTS } from '../lib/workspace';
import { downloadBlob, saveResultImage } from './result-image';
import { bindDateInput, note, type WorkspaceDom } from './workspace-dom';

type DecisionRetryAction = 'image' | 'calendar-move' | 'calendar-visit';

export function bindDecision(model: WorkspaceDom, cancel: () => void) {
  const { get } = model;
  const visitDate = get<HTMLInputElement>('#visit-date');
  const setVisitDate = bindDateInput(visitDate);
  const moveButton = get<HTMLButtonElement>('#calendar-move');
  const recheck = get<HTMLInputElement>('#calendar-recheck');
  const recheckReason = get('#calendar-recheck-reason');
  function syncRecheck(now = new Date()) {
    const date = model.state.request.date;
    const unavailable = !!date && !canAddRecheckReminder(date, now);
    recheck.disabled = unavailable;
    recheckReason.hidden = !unavailable;
    if (unavailable) recheck.checked = false;
    return unavailable;
  }
  const visitButton = get<HTMLButtonElement>('#calendar-visit');
  const saveImageButton = get<HTMLButtonElement>('#save-image');
  const statusBox = get('#decision-status');
  const feedback = get('#decision-feedback');
  const retryButton = get<HTMLButtonElement>('#decision-retry');
  let feedbackState: ActionFeedbackState<DecisionRetryAction> = idleActionState();
  let savingImage = false;

  function applyFeedback(next: ActionFeedbackState<DecisionRetryAction>) {
    feedbackState = next;
    statusBox.hidden = next.phase === 'idle';
    note(feedback, next.message);
    retryButton.hidden = next.retryAction === null;
  }

  function render() {
    const state = model.state;
    const card = state.decided === null ? null : state.cards[state.decided];
    get('#decision-empty').hidden = !!card;
    get('#decision-tools').hidden = !card;
    if (card) get('#decision-result').textContent = `${card.name}${finalParticle(card.name)} 정했습니다.`;
    setVisitDate(state.visitDate);
    visitButton.disabled = !visitDate.value;
    syncRecheck();
    get('#date-warning').hidden = true;
    applyFeedback(idleActionState());
  }

  function calendar(visit: boolean, fromRetry = false) {
    const { state } = model;
    const slot = state.decided;
    if (slot === null || !state.cards[slot]) return;
    const date = visit ? visitDate.value : state.request.date;
    if (!date) {
      get('#date-warning').hidden = false;
      model.announce('요청서의 이사 날짜를 채우세요.');
      return;
    }
    get('#date-warning').hidden = true;
    const now = new Date();
    const recheckUnavailable = syncRecheck(now);
    const trigger = visit ? visitButton : moveButton;
    trigger.disabled = true;
    applyFeedback(startActionState(visit ? '방문 견적 캘린더 파일을 만들고 있습니다.' : '이사 캘린더 파일을 만들고 있습니다.'));
    try {
      const name = state.cards[slot].name;
      const uid = `${visit ? 'visit' : 'move'}-${date}-${encodeURIComponent(name)}@quote3`;
      const total = compareQuotes(state.calls.map(callAmounts)).rows[slot].total;
      const text = createMoveCalendar({
        date, moverName: name, total, phone: state.calls[slot].phone, uid, stamp: now, visit,
        includeRecheckReminder: !visit && !recheckUnavailable && recheck.checked,
      });
      downloadBlob(new Blob([text], { type: 'text/calendar;charset=utf-8' }), visit ? '방문-견적.ics' : '이사.ics');
      applyFeedback(succeedActionState(visit ? '방문 견적 캘린더 파일을 저장했습니다.' : '이사 캘린더 파일을 저장했습니다.'));
      if (fromRetry) trigger.focus();
    } catch {
      applyFeedback(failActionState(
        visit ? '방문 견적 캘린더 파일을 만들지 못했습니다. 다시 시도해 주세요.' : '이사 캘린더 파일을 만들지 못했습니다. 다시 시도해 주세요.',
        visit ? 'calendar-visit' : 'calendar-move',
      ));
    } finally {
      trigger.disabled = visit ? !visitDate.value : false;
    }
    model.announce(feedback.textContent!);
  }

  async function saveImage(fromRetry = false) {
    if (savingImage) return;
    savingImage = true;
    const { state, snapshot } = model;
    saveImageButton.disabled = true;
    applyFeedback(startActionState('비교 결과 이미지를 만들고 있습니다.'));
    const { rows } = compareQuotes(state.calls.map(callAmounts));
    try {
      await saveResultImage(SLOTS.map((slot) => ({
        name: state.cards[slot]?.name ?? `${SHEET_NAMES[slot]} 장 비어 있음`,
        total: rows[slot].total, crew: state.calls[slot].crew, extras: state.calls[slot].extras,
        chosen: state.decided === slot,
      })), snapshot.weekStart);
      applyFeedback(succeedActionState('비교 결과 이미지를 저장했습니다.'));
      if (fromRetry) saveImageButton.focus();
    } catch {
      applyFeedback(failActionState('비교 결과 이미지를 만들지 못했습니다. 다시 시도해 주세요.', 'image'));
    } finally {
      savingImage = false;
      saveImageButton.disabled = false;
    }
    model.announce(feedback.textContent!);
  }

  const moveDateInput = get<HTMLInputElement>('#request-date');
  // The request form updates the model when the event bubbles to it.
  for (const type of ['input', 'change'] as const) {
    document.addEventListener(type, (event) => { if (event.target === moveDateInput) syncRecheck(); });
  }
  recheck.addEventListener('change', () => { syncRecheck(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncRecheck(); });

  moveButton.addEventListener('click', () => calendar(false));
  visitButton.addEventListener('click', () => calendar(true));
  visitDate.addEventListener('input', () => {
    model.state.visitDate = visitDate.value;
    visitButton.disabled = !visitDate.value;
    model.persist('decision');
  });
  saveImageButton.addEventListener('click', () => { void saveImage(); });
  retryButton.addEventListener('click', () => {
    const action = feedbackState.retryAction;
    if (action === 'image') void saveImage(true);
    else if (action === 'calendar-move') calendar(false, true);
    else if (action === 'calendar-visit') calendar(true, true);
  });
  get('#decision-cancel').addEventListener('click', cancel);
  return render;
}
