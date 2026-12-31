import {
  classifySnapshotFailure, emptyResultMessage, shouldShowEmptyResult, snapshotFailureMessage,
  SLOW_RESPONSE_MESSAGE, SLOW_RESPONSE_MS, type SnapshotObservation,
} from '../lib/stability-states';

export const SNAPSHOT_OBSERVER_EVENT = 'genrank:snapshot-observer';

type SnapshotOutcome = 'success' | 'error';
type ObservedRequest = {
  started: number;
  signal?: AbortSignal | null;
  result: Promise<SnapshotObservation>;
  finished: Promise<SnapshotOutcome>;
};
type SnapshotObserver = (request: ObservedRequest) => void;

// Layout serializes this function before Astro's deferred workspace script.
// Keep runtime dependencies inside the function so the inline copy can run on its own.
export function observeSnapshotFetch(connectionEvent: string) {
  const status = document.querySelector<HTMLElement>('#snapshot-status');
  const retry = status?.querySelector<HTMLButtonElement>('#snapshot-retry');
  if (!status || !retry) return;

  const originalFetch = window.fetch;
  const pending: ObservedRequest[] = [];
  let observe: SnapshotObserver = (request) => { pending.push(request); };

  function connect(event: Event) {
    observe = (event as CustomEvent<SnapshotObserver>).detail;
    pending.splice(0).forEach(observe);
  }

  function isSnapshotRequest(input: RequestInfo | URL) {
    const url = input instanceof Request ? input.url : input;
    try {
      return new URL(url, document.baseURI).pathname.endsWith('/data/snapshot.json');
    } catch {
      return false;
    }
  }

  async function inspectSnapshotResponse(request: Promise<Response>, signal?: AbortSignal | null): Promise<SnapshotObservation> {
    try {
      const response = await request;
      if (!response.ok) return { type: 'http-error', status: response.status };
      return { type: 'body', text: await response.clone().text() };
    } catch (error) {
      const aborted = !!signal?.aborted || (error instanceof DOMException && error.name === 'AbortError');
      return { type: 'request-error', aborted };
    }
  }

  const wrappedFetch: typeof fetch = function (this: Window, ...args) {
    const request = originalFetch.apply(this, args);
    const [input, init] = args;
    if (isSnapshotRequest(input)) {
      const signal = init?.signal === undefined && input instanceof Request ? input.signal : init?.signal;
      const finished = new Promise<SnapshotOutcome>((resolve) => {
        // 앱은 성공 시 상태를 숨기고, 실패 시 재시도 버튼을 표시합니다.
        const observer = new MutationObserver(() => {
          if (!status.hidden && retry.hidden) return;
          observer.disconnect();
          resolve(status.hidden ? 'success' : 'error');
        });
        observer.observe(status, { attributes: true, attributeFilter: ['hidden'], subtree: true });
      });
      observe({ started: performance.now(), signal, result: inspectSnapshotResponse(request, signal), finished });
    }
    return request;
  };

  document.addEventListener(connectionEvent, connect, { once: true });
  window.fetch = wrappedFetch;
}

function createNotice(id: string) {
  const notice = document.createElement('p');
  notice.id = id;
  notice.className = 'notice';
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  return notice;
}

function bindEmptyResult(workspace: HTMLElement, stack: HTMLElement) {
  const notice = createNotice('empty-result-notice');
  stack.before(notice);

  function update() {
    const hasConditions = !stack.querySelector('.empty-sheet') &&
      !!workspace.querySelector('input[name="condition"]:checked');
    const sheets = Array.from(stack.querySelectorAll('article.quote-sheet'));
    const emptySheets = sheets.filter((sheet) => sheet.querySelector('h3')?.textContent?.trim() === '비어 있는 장').length;
    const hasCompany = sheets.some((sheet) => sheet.querySelector('.sheet-actions button[data-action="replace"]'));
    if (!shouldShowEmptyResult(hasConditions, emptySheets, hasCompany)) {
      notice.hidden = true;
      return;
    }

    const hasRegion = !!workspace.querySelector<HTMLSelectElement>('#region')?.value;
    const excludesPlatforms = !!workspace.querySelector<HTMLInputElement>('input[name="platforms"]')?.checked;
    const message = emptyResultMessage(hasRegion, excludesPlatforms);
    if (notice.textContent !== message) notice.textContent = message;
    notice.hidden = false;
  }

  new MutationObserver(update).observe(stack, { childList: true, subtree: true, characterData: true });
  workspace.querySelector('#condition-form')?.addEventListener('change', () => queueMicrotask(update));
  update();
}

function bindSnapshotStatus(status: HTMLElement, message: HTMLElement, retry: HTMLButtonElement) {
  const slowNotice = createNotice('snapshot-slow-notice');
  slowNotice.textContent = SLOW_RESPONSE_MESSAGE;
  status.after(slowNotice);

  let latestRequest: ObservedRequest | undefined;

  function observe(request: ObservedRequest) {
    latestRequest = request;
    slowNotice.hidden = true;
    const timer = window.setTimeout(() => {
      if (request === latestRequest) slowNotice.hidden = false;
    }, Math.max(0, SLOW_RESPONSE_MS - (performance.now() - request.started)));
    void request.finished.then(async (outcome) => {
      window.clearTimeout(timer);
      if (request !== latestRequest) return;
      slowNotice.hidden = true;
      if (outcome === 'success') return;
      const failure = request.signal?.aborted
        ? { kind: 'timeout' } as const
        : classifySnapshotFailure(await request.result, request.signal?.aborted);
      if (request !== latestRequest || status.hidden || retry.hidden) return;
      const text = snapshotFailureMessage(failure);
      if (message.textContent !== text) message.textContent = text;
    });
  }

  document.dispatchEvent(new CustomEvent(SNAPSHOT_OBSERVER_EVENT, { detail: observe }));
}

function start() {
  const workspace = document.querySelector<HTMLElement>('[data-workspace]');
  const stack = workspace?.querySelector<HTMLElement>('#sheet-stack');
  if (workspace && stack) bindEmptyResult(workspace, stack);

  const status = workspace?.querySelector<HTMLElement>('#snapshot-status');
  const message = status?.querySelector<HTMLElement>('#snapshot-message');
  const retry = status?.querySelector<HTMLButtonElement>('#snapshot-retry');
  if (status && message && retry) bindSnapshotStatus(status, message, retry);
}

if (typeof document !== 'undefined') start();
