import {
  emptyResultMessage, shouldShowEmptyResult, SLOW_RESPONSE_MESSAGE, SLOW_RESPONSE_MS,
} from '../lib/stability-states';

export const SNAPSHOT_OBSERVER_EVENT = 'genrank:snapshot-observer';

type ObservedRequest = {
  started: number;
  finished: Promise<void>;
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
  const stopObservers = new Set<() => void>();
  let observe: SnapshotObserver = (request) => { pending.push(request); };

  function uninstall() {
    document.removeEventListener(connectionEvent, connect);
    for (const stop of stopObservers) stop();
    pending.length = 0;
    try {
      if (window.fetch === wrappedFetch) window.fetch = originalFetch;
    } catch {
      // The host may protect its fetch property.
    }
  }

  function connect(event: Event) {
    try {
      const listener = (event as CustomEvent<SnapshotObserver>).detail;
      if (!listener) {
        uninstall();
        return;
      }
      observe = listener;
      pending.splice(0).forEach(observe);
    } catch {
      uninstall();
    }
  }

  function isSnapshotRequest(input: RequestInfo | URL) {
    const url = input instanceof Request ? input.url : input;
    try {
      return new URL(url, document.baseURI).pathname.endsWith('/data/snapshot.json');
    } catch {
      return false;
    }
  }

  const wrappedFetch: typeof fetch = function (this: Window, ...args) {
    const request = originalFetch.apply(this, args);
    try {
      if (!isSnapshotRequest(args[0])) return request;
      const started = performance.now();
      let finish!: () => void;
      const finished = new Promise<void>((resolve) => { finish = resolve; });
      const observer = new MutationObserver(() => {
        if (status.hidden || !retry.hidden) stop();
      });
      function stop() {
        observer.disconnect();
        stopObservers.delete(stop);
        finish();
      }
      stopObservers.add(stop);
      observer.observe(status, { attributes: true, attributeFilter: ['hidden'], subtree: true });
      observe({ started, finished });
    } catch {
      uninstall();
    }
    return request;
  };

  try {
    document.addEventListener(connectionEvent, connect, { once: true });
    window.fetch = wrappedFetch;
  } catch {
    uninstall();
  }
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

function bindSnapshotStatus(status: HTMLElement) {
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
    void request.finished.then(() => {
      window.clearTimeout(timer);
      if (request === latestRequest) slowNotice.hidden = true;
    });
  }

  document.dispatchEvent(new CustomEvent(SNAPSHOT_OBSERVER_EVENT, { detail: observe }));
}

function start() {
  const workspace = document.querySelector<HTMLElement>('[data-workspace]');
  const stack = workspace?.querySelector<HTMLElement>('#sheet-stack');
  if (workspace && stack) bindEmptyResult(workspace, stack);

  const status = workspace?.querySelector<HTMLElement>('#snapshot-status');
  if (status) bindSnapshotStatus(status);
}

if (typeof document !== 'undefined') start();
