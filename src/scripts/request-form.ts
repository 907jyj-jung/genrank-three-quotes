import { formatQuoteRequest, validateQuoteRequest } from '../lib/quote';
import {
  failActionState,
  idleActionState,
  isAbortError,
  startActionState,
  succeedActionState,
  type ActionFeedbackState,
} from '../lib/reliability';
import { LARGE_ITEMS, type WorkspaceState } from '../lib/workspace';
import { bindDateInput, note, type WorkspaceDom } from './workspace-dom';

export function bindRequest(model: WorkspaceDom) {
  const { get, all } = model;
  const form = get<HTMLFormElement>('#request-form');
  const date = get<HTMLInputElement>('#request-date');
  const setDate = bindDateInput(date);
  const text = get<HTMLTextAreaElement>('#request-text');
  const statusBox = get('#request-status');
  const feedback = get('#request-feedback');
  const shareButton = get<HTMLButtonElement>('#share');
  const shareRetry = get<HTMLButtonElement>('#share-retry');
  const nativeTextSizing = CSS.supports('field-sizing', 'content');
  let tried = false;
  let sharing = false;

  function renderStatus(next: ActionFeedbackState<'share'>, asNotice = false) {
    statusBox.classList.toggle('notice', asNotice);
    statusBox.hidden = next.phase === 'idle';
    note(feedback, next.message);
    shareRetry.hidden = next.retryAction !== 'share';
  }

  function fitText() {
    text.style.height = '';
    const height = text.scrollHeight + text.offsetHeight - text.clientHeight;
    if (height > text.offsetHeight) text.style.height = `${height}px`;
  }

  if (!nativeTextSizing) {
    let textWidth = 0;
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === textWidth) return;
      textWidth = entry.contentRect.width;
      fitText();
    }).observe(text);
    void document.fonts.ready.then(fitText);
    document.fonts.addEventListener('loadingdone', fitText);
  }

  function errors() {
    const result = validateQuoteRequest(model.state.request);
    for (const key of ['date', 'origin', 'destination', 'sizePyeong'] as const) {
      note(get(`#error-${key}`), tried ? result[key] ?? '' : '');
      get(`#request-${key}`).setAttribute('aria-invalid', String(tried && !!result[key]));
    }
    return Object.keys(result);
  }

  function updateText() {
    const state = model.state;
    if (!state.editedText) text.value = state.text = formatQuoteRequest(state.request) ?? '';
    if (!nativeTextSizing) fitText();
    get('#regenerate').hidden = get('#edited-note').hidden = !state.editedText;
    errors();
  }

  function sync() {
    const state = model.state;
    for (const input of all<HTMLInputElement | HTMLTextAreaElement>('#request-form [name]')) {
      if (input === date) {
        setDate(state.request.date);
      } else if (input.name === 'largeItems' && input instanceof HTMLInputElement) {
        input.checked = state.request.largeItems.some((item) => item === input.value);
      } else if (input instanceof HTMLInputElement && input.type === 'checkbox') {
        input.checked = Boolean(state.request[input.name as keyof WorkspaceState['request']]);
      } else input.value = String(state.request[input.name as keyof WorkspaceState['request']]);
    }
    text.value = state.text;
    updateText();
  }

  async function runShare(fromRetry = false) {
    if (sharing) return;
    tried = true;
    const invalid = errors();
    const state = model.state;
    if (invalid.length) {
      get(`#request-${invalid[0]}`).focus();
      model.announce('견적 요청서의 필수 항목을 확인하세요.');
      return;
    }
    if (!state.text.trim()) {
      text.focus();
      renderStatus(succeedActionState('보낼 요청서 문장을 적거나 다시 만드세요.'), false);
      model.announce(feedback.textContent!);
      return;
    }
    sharing = true;
    shareButton.disabled = true;
    renderStatus(startActionState('요청서를 보낼 앱을 열고 있습니다.'), true);
    try {
      await navigator.share({ text: state.text });
      renderStatus(succeedActionState('요청서를 보냈습니다.'), false);
      model.announce(feedback.textContent!);
      if (fromRetry) shareButton.focus();
    } catch (error) {
      if (isAbortError(error)) {
        renderStatus(idleActionState(), false);
        if (fromRetry) shareButton.focus();
        return;
      }
      renderStatus(failActionState('요청서를 보내지 못했습니다. 다시 시도하거나 요청서 복사를 이용해 주세요.', 'share'), true);
      model.announce(feedback.textContent!);
    } finally {
      sharing = false;
      shareButton.disabled = false;
    }
  }

  form.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    const state = model.state;
    if (input === text) {
      state.text = input.value;
      state.editedText = true;
    } else if (input.name === 'largeItems') {
      state.request.largeItems = LARGE_ITEMS.filter((item) => all<HTMLInputElement>('input[name="largeItems"]')
        .some((box) => box.value === item && box.checked));
    } else if (input instanceof HTMLInputElement && input.type === 'checkbox') {
      state.request[input.name as 'originElevator' | 'destinationElevator'] = input.checked;
    } else {
      const key = input.name as 'date' | 'origin' | 'destination' | 'sizePyeong' | 'originFloor' | 'destinationFloor' | 'notes';
      state.request[key] = input.value;
    }
    if (state.request.date) get('#date-warning').hidden = true;
    updateText();
    renderStatus(idleActionState(), false);
    model.persist('request');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    tried = true;
    const invalid = errors();
    const state = model.state;
    if (invalid.length) {
      get(`#request-${invalid[0]}`).focus();
      model.announce('견적 요청서의 필수 항목을 확인하세요.');
      return;
    }
    const action = (event.submitter as HTMLButtonElement | null)?.value || 'copy';
    if (action === 'regenerate') {
      state.editedText = false;
      sync();
      model.persist('request');
      text.focus();
      renderStatus(succeedActionState('요청서 문장을 다시 만들었습니다.'), false);
      return;
    }
    if (!state.text.trim()) {
      text.focus();
      renderStatus(succeedActionState('보낼 요청서 문장을 적거나 다시 만드세요.'), false);
      model.announce(feedback.textContent!);
      return;
    }
    if (action === 'share') {
      await runShare();
      return;
    }
    try {
      await navigator.clipboard.writeText(state.text);
      renderStatus(succeedActionState('요청서를 복사했습니다.'), false);
    } catch {
      text.focus();
      text.select();
      renderStatus(succeedActionState('요청서 문장을 선택했습니다. 브라우저의 복사 기능을 사용하세요.'), false);
    }
    model.announce(feedback.textContent!);
  });
  shareRetry.addEventListener('click', () => { void runShare(true); });
  shareButton.hidden = typeof navigator.share !== 'function';
  return sync;
}
