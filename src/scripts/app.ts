import builtSnapshot from '../../data/snapshot.json';
import { formatKstDateTime, staleMessage } from '../lib/freshness';
import { withBase } from '../lib/links';
import { readStoredState, resumeTarget } from '../lib/reliability';
import { snapshotSchema } from '../lib/schema';
import { selectQuotes, type Slot } from '../lib/select';
import { initialState, reconcileState, STAGES, STORAGE_KEY, type Selection, type Stage } from '../lib/workspace';
import { bindCards } from './card-actions';
import { bindComparison } from './comparison';
import { bindConditions } from './conditions';
import { bindDecision } from './decision';
import { bindRequest } from './request-form';
import { note, type WorkspaceDom } from './workspace-dom';

const workspace = document.querySelector<HTMLElement>('[data-workspace]');
if (workspace) start(workspace);

type StorageIssue = 'unavailable' | 'quota' | 'corrupt';

function start(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => Array.from(root.querySelectorAll<T>(selector));
  const desktop = matchMedia('(min-width: 800px)');
  const conditionDetails = get<HTMLDetailsElement>('#condition-details');
  const live = get('#live-message');
  const storageWarning = get('#storage-warning');
  const storageMessage = get('#storage-message');
  const storageRetry = get<HTMLButtonElement>('#storage-retry');
  const storageClear = get<HTMLButtonElement>('#storage-clear');
  const resumeNotice = get('#resume-notice');
  const resumeLink = get<HTMLAnchorElement>('#resume-link');
  const snapshot = snapshotSchema.parse(builtSnapshot);
  const selection: Selection = JSON.parse(root.dataset.selection!);
  const isPreset = root.dataset.preset === 'true';
  let storageEnabled = true;
  let storageIssue: StorageIssue | null = null;
  let hasUserState = false;
  let loadingSnapshot = false;

  const model: WorkspaceDom = {
    root, get, all, snapshot,
    state: initialState(selection, selectQuotes(snapshot, selection).cards),
    persist(stage) {
      if (stage) model.state.stage = stage;
      hasUserState = true;
      if (!storageEnabled || conditions.pending()) return;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
      } catch {
        let unavailable = false;
        try {
          void window.localStorage;
        } catch {
          unavailable = true;
        }
        showStorageIssue(unavailable ? 'unavailable' : 'quota');
      }
    },
    announce(message) {
      live.textContent = '';
      requestAnimationFrame(() => { live.textContent = message; });
    },
  };

  const request = bindRequest(model);
  const conditions = bindConditions(model, refresh);
  const cards = bindCards(model, {
    refresh() { comparison.render(true); decision(); },
    decide(slot) { decide(slot, 'sheets'); },
    restoreConditions() { conditions.finish(model.state, selection, true, ''); },
  });
  const comparison = bindComparison(model, {
    replace(slot) { cards.replace(slot, 'compare'); },
    decide(slot) { decide(slot, 'compare'); },
  });
  const decision = bindDecision(model, () => {
    model.state.decided = null;
    model.state.visitDate = '';
    refresh();
    model.persist('decision');
    get('#decision').focus({ preventScroll: true });
    model.announce('업체 결정을 취소했습니다.');
  });

  function refresh() {
    cards.render();
    request();
    comparison.render(true);
    decision();
  }

  function showStorageIssue(issue: StorageIssue) {
    storageIssue = issue;
    storageEnabled = false;
    if (issue === 'corrupt') {
      storageMessage.textContent = '저장된 기록을 읽지 못해 처음 상태로 이어서 작업합니다. 원하면 손상된 저장 기록을 지울 수 있습니다.';
      storageClear.hidden = false;
    } else if (issue === 'quota') {
      storageMessage.textContent = '브라우저 저장 공간이 부족하거나 저장할 수 없어 입력한 내용이 저장되지 않았습니다. 작업은 계속할 수 있습니다.';
      storageClear.hidden = true;
    } else {
      storageMessage.textContent = '이 브라우저에서는 저장소를 사용할 수 없어 입력한 내용이 저장되지 않습니다. 작업은 계속할 수 있습니다.';
      storageClear.hidden = true;
    }
    storageRetry.hidden = false;
    storageWarning.hidden = false;
  }

  function clearStorageIssue() {
    storageIssue = null;
    storageEnabled = true;
    storageWarning.hidden = true;
    storageRetry.hidden = true;
    storageClear.hidden = true;
  }

  function showResumeNotice(stage: Stage) {
    const target = resumeTarget(stage);
    resumeLink.href = target.href;
    resumeLink.textContent = target.label;
    resumeNotice.hidden = false;
  }

  function decide(slot: Slot, stage: Stage) {
    const state = model.state;
    if (!state.cards[slot]) return;
    if (state.decided !== slot) state.visitDate = '';
    state.decided = slot;
    cards.render(slot);
    comparison.render();
    decision();
    model.persist('decision');
    model.announce(get('#decision-result').textContent!);
    if (stage === 'compare') {
      history.pushState(null, '', '#decision');
      const section = get('#decision');
      section.focus({ preventScroll: true });
      section.scrollIntoView();
    } else get(`[data-card="${slot}"] [data-decision-link]`)?.focus({ preventScroll: true });
  }

  let mobileConditionsOpen = false;
  function layout() {
    conditionDetails.open = desktop.matches || mobileConditionsOpen;
    comparison.layout(desktop.matches);
    updateDock();
  }
  conditionDetails.addEventListener('toggle', () => {
    if (!desktop.matches) mobileConditionsOpen = conditionDetails.open;
  });
  function updateDock() {
    const dock = get('#mobile-request');
    dock.hidden = get('#request').getBoundingClientRect().top < window.innerHeight - (dock.offsetHeight || 60);
  }
  desktop.addEventListener('change', layout);
  window.addEventListener('scroll', updateDock, { passive: true });
  window.addEventListener('resize', updateDock);
  layout();

  root.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    if (!link) return;
    const target = link.hash.slice(1);
    const stage = STAGES.find((key) => target === key || target.startsWith(`${key}-`));
    if (stage) model.persist(stage);
  });

  const stored = readStoredState(() => window.localStorage, STORAGE_KEY, snapshot);
  let restored = null;
  if (stored.status === 'ok') {
    restored = stored.state;
  } else if (stored.status === 'corrupt') {
    showStorageIssue('corrupt');
  } else if (stored.status === 'unavailable') {
    showStorageIssue('unavailable');
  }
  if (restored) {
    hasUserState = true;
    if (isPreset) conditions.ask(restored, selection, '', true);
    else model.state = restored;
    showResumeNotice(restored.stage);
  }
  conditions.render();
  refresh();
  const pageUrl = new URL(location.href);
  const add = pageUrl.searchParams.get('add');
  if (!isPreset && add) {
    cards.add(add);
    pageUrl.searchParams.delete('add');
    history.replaceState(null, '', pageUrl);
  } else if (restored && !isPreset &&
    (!location.hash || (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type === 'reload')) {
    requestAnimationFrame(() => {
      history.replaceState(null, '', `#${model.state.stage}`);
      get(`#${model.state.stage}`).scrollIntoView();
    });
  }

  storageRetry.addEventListener('click', () => {
    const previousIssue = storageIssue;
    if (previousIssue === 'corrupt') {
      const result = readStoredState(() => window.localStorage, STORAGE_KEY, model.snapshot);
      if (result.status === 'corrupt') {
        showStorageIssue('corrupt');
        model.announce('저장된 기록을 아직 읽지 못했습니다.');
        return;
      }
      if (result.status === 'unavailable') {
        showStorageIssue('unavailable');
        model.announce('저장소를 사용할 수 없습니다.');
        return;
      }
      clearStorageIssue();
      if (result.status === 'ok' && !hasUserState) {
        hasUserState = true;
        if (isPreset) conditions.ask(result.state, selection, '', true);
        else {
          model.state = result.state;
          conditions.render();
          refresh();
        }
        showResumeNotice(result.state.stage);
      } else if (hasUserState && !conditions.pending()) {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
        } catch {
          showStorageIssue('quota');
          model.announce('저장소에 기록하지 못했습니다.');
          return;
        }
      }
      model.announce('저장소 연결을 복구했습니다.');
      return;
    }

    if (hasUserState && !conditions.pending()) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
        clearStorageIssue();
        model.announce('저장소 연결을 복구했습니다.');
      } catch {
        const check = readStoredState(() => window.localStorage, STORAGE_KEY, model.snapshot);
        showStorageIssue(check.status === 'unavailable' ? 'unavailable' : 'quota');
        model.announce('저장소를 아직 사용할 수 없습니다.');
      }
      return;
    }

    const result = readStoredState(() => window.localStorage, STORAGE_KEY, model.snapshot);
    if (result.status === 'unavailable') {
      showStorageIssue('unavailable');
      model.announce('저장소를 아직 사용할 수 없습니다.');
      return;
    }
    if (result.status === 'corrupt') {
      showStorageIssue('corrupt');
      model.announce('저장된 기록을 읽지 못했습니다.');
      return;
    }
    try {
      const probeKey = `${STORAGE_KEY}.probe`;
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
    } catch {
      showStorageIssue('quota');
      model.announce('저장소를 아직 사용할 수 없습니다.');
      return;
    }
    clearStorageIssue();
    if (result.status === 'ok') {
      hasUserState = true;
      if (isPreset) conditions.ask(result.state, selection, '', true);
      else {
        model.state = result.state;
        conditions.render();
        refresh();
      }
      showResumeNotice(result.state.stage);
    }
    model.announce('저장소 연결을 복구했습니다.');
  });

  storageClear.addEventListener('click', () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      clearStorageIssue();
      if (hasUserState && !conditions.pending()) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
      }
      model.announce('손상된 저장 기록을 지우고 저장을 다시 시작했습니다.');
    } catch {
      showStorageIssue('unavailable');
      model.announce('저장 기록을 지우지 못했습니다.');
    }
  });

  async function loadSnapshot(manual = false) {
    if (loadingSnapshot) return;
    loadingSnapshot = true;
    const status = get('#snapshot-status');
    const message = get('#snapshot-message');
    const retry = get<HTMLButtonElement>('#snapshot-retry');
    const controller = new AbortController();
    let loading = 0;
    if (manual) {
      status.hidden = false;
      message.textContent = '최신 문의처 기록을 불러오고 있습니다.';
    } else {
      status.hidden = true;
      loading = window.setTimeout(() => {
        status.hidden = false;
        message.textContent = '최신 문의처 기록을 불러오고 있습니다.';
      }, 800);
    }
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    retry.hidden = true;
    try {
      const response = await fetch(withBase('data/snapshot.json'), { signal: controller.signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('snapshot');
      const next = snapshotSchema.parse(await response.json());
      if (JSON.stringify(next) !== JSON.stringify(model.snapshot)) {
        model.snapshot = next;
        if (!hasUserState) model.state = initialState(selection, selectQuotes(next, selection).cards);
        else model.state = reconcileState(next, model.state);
        conditions.render(true);
        cards.render();
        comparison.render(true);
        decision();
        const week = document.querySelector<HTMLTimeElement>('[data-week]')!;
        week.dateTime = next.weekStart;
        week.textContent = `${next.weekStart} 주`;
        const fetched = document.querySelector<HTMLTimeElement>('[data-fetched-at]');
        if (fetched) {
          fetched.dateTime = next.fetchedAt;
          fetched.textContent = formatKstDateTime(next.fetchedAt);
        }
      }
      status.hidden = true;
    } catch {
      status.hidden = false;
      message.textContent = '문의처 기록을 불러오지 못했습니다. 연결을 확인하고 다시 불러 주세요.';
      retry.hidden = false;
    } finally {
      loadingSnapshot = false;
      clearTimeout(loading);
      clearTimeout(timeout);
      const stale = document.querySelector<HTMLElement>('[data-stale]')!;
      note(stale, staleMessage(model.snapshot.weekStart));
      updateDock();
    }
  }
  get('#snapshot-retry').addEventListener('click', () => { void loadSnapshot(true); });
  void loadSnapshot();
}
