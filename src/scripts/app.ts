import builtSnapshot from '../../data/snapshot.json';
import { formatKstDateTime, staleMessage } from '../lib/freshness';
import { withBase } from '../lib/links';
import { readStoredState, resumeTarget } from '../lib/reliability';
import { snapshotSchema } from '../lib/schema';
import { selectQuotes, type Slot } from '../lib/select';
import { snapshotFailureMessage, snapshotReadFailure } from '../lib/stability-states';
import { saveWorkspace } from '../lib/storage';
import { builtWeeklyDiff } from '../lib/weekly-data';
import { initialState, reconcileState, STAGES, STORAGE_KEY, type Selection, type Stage, type WorkspaceState } from '../lib/workspace';
import { bindBoxSide } from './box-side';
import { bindCards } from './card-actions';
import { bindComparison } from './comparison';
import { bindConditions } from './conditions';
import { bindDecision } from './decision';
import { bindRequest } from './request-form';
import { bindV2Panels, fetchWeeklyDiff } from './v2-panels';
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
  const fallbackWeeklyDiff = builtWeeklyDiff(snapshot.weekStart);
  const selection: Selection = JSON.parse(root.dataset.selection!);
  const isPreset = root.dataset.preset === 'true';
  let storageEnabled = true;
  let storageIssue: StorageIssue | null = null;
  let hasUserState = false;
  let loadingSnapshot = false;
  let refreshController: AbortController | undefined;

  const model: WorkspaceDom = {
    root, get, all, snapshot,
    state: initialState(selection, selectQuotes(snapshot, selection).cards),
    persist(stage) {
      if (stage) model.state.stage = stage;
      hasUserState = true;
      if (!storageEnabled || conditions.pending()) return;
      try {
        writeState();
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
  const panels = bindV2Panels(model, fallbackWeeklyDiff);
  const renderBoxSide = bindBoxSide(model);
  const conditions = bindConditions(model, refresh, renderSelection);
  const cards = bindCards(model, {
    refresh() { comparison.render(true); decision(); panels.render(conditions.activeSelection()); },
    regionSlug() { return conditions.activeSelection().regionSlug; },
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

  function renderSelection() {
    cards.render();
    const active = conditions.activeSelection();
    panels.render(active);
    renderBoxSide(active.regionSlug);
  }

  function refresh() {
    renderSelection();
    request();
    comparison.render(true);
    decision();
  }

  function writeState() {
    saveWorkspace(window.localStorage, model.state, model.snapshot.weekStart);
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

  function restore(state: WorkspaceState) {
    hasUserState = true;
    if (isPreset) conditions.ask(state, selection, '', true);
    else {
      model.state = state;
      conditions.render();
      refresh();
    }
    showResumeNotice(state.stage);
    return panels.showReturn(state, conditions.activeSelection());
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

  const homeRegion = root.querySelector<HTMLButtonElement>('#home-box-side-region');
  let conditionsOpen = false;
  function layout() {
    conditionDetails.open = (desktop.matches && !homeRegion) || conditionsOpen;
    comparison.layout(desktop.matches);
    updateDock();
  }
  conditionDetails.addEventListener('toggle', () => {
    if (!desktop.matches || homeRegion) conditionsOpen = conditionDetails.open;
    homeRegion?.setAttribute('aria-expanded', String(conditionDetails.open));
  });
  if (homeRegion) {
    homeRegion.addEventListener('click', () => {
      conditionDetails.open = true;
      get<HTMLSelectElement>('#region').focus();
    });
    homeRegion.hidden = false;
  }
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
  const returning = restored ? restore(restored) : false;
  if (!restored || isPreset) {
    conditions.render();
    refresh();
  }
  const pageUrl = new URL(location.href);
  const add = pageUrl.searchParams.get('add');
  if (!isPreset && add) {
    cards.add(add);
    pageUrl.searchParams.delete('add');
    history.replaceState(null, '', pageUrl);
  } else if (restored && !isPreset && !returning &&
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
        restore(result.state);
      } else if (hasUserState && !conditions.pending()) {
        try {
          writeState();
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
        writeState();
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
    if (result.status === 'ok') restore(result.state);
    model.announce('저장소 연결을 복구했습니다.');
  });

  storageClear.addEventListener('click', () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      clearStorageIssue();
      if (hasUserState && !conditions.pending()) {
        writeState();
      }
      model.announce('손상된 저장 기록을 지우고 저장을 다시 시작했습니다.');
    } catch {
      showStorageIssue('unavailable');
      model.announce('저장 기록을 지우지 못했습니다.');
    }
  });

  async function loadSnapshot(manual = false, keyboard = false) {
    if (loadingSnapshot) return;
    loadingSnapshot = true;
    const status = get('#snapshot-status');
    const message = get('#snapshot-message');
    const retry = get<HTMLButtonElement>('#snapshot-retry');
    let moveFocus = keyboard && document.activeElement === retry;
    const trackFocus = (event: FocusEvent) => {
      if (event.target !== retry && event.target !== document.body) moveFocus = false;
    };
    if (moveFocus) document.addEventListener('focusin', trackFocus, true);
    const controller = new AbortController();
    refreshController?.abort();
    refreshController = controller;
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
    const weeklyRequest = fetchWeeklyDiff(fallbackWeeklyDiff, controller.signal);
    retry.hidden = true;
    let stage: 'fetch' | 'json' | 'schema' | 'render' = 'fetch';
    let response: Response | undefined;
    try {
      response = await fetch(withBase('data/snapshot.json'), { signal: controller.signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('snapshot');
      stage = 'json';
      const data = await response.json();
      stage = 'schema';
      const next = snapshotSchema.parse(data);
      stage = 'render';
      if (JSON.stringify(next) !== JSON.stringify(model.snapshot)) {
        const changedWeek = next.weekStart !== model.snapshot.weekStart;
        model.snapshot = next;
        if (!hasUserState) model.state = initialState(selection, selectQuotes(next, selection).cards);
        else model.state = reconcileState(next, model.state);
        conditions.render(true);
        renderSelection();
        if (changedWeek) panels.showReturn(conditions.pendingState() ?? model.state, conditions.activeSelection());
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
      if (moveFocus && (document.activeElement === document.body || document.activeElement === retry)) {
        const heading = get('h1');
        heading.tabIndex = -1;
        heading.focus();
      }
    } catch (error) {
      const failure = response && !response.ok
        ? { kind: 'http' as const, status: response.status }
        : stage === 'fetch' || stage === 'json'
          ? snapshotReadFailure(error, controller.signal, stage)
          : { kind: stage };
      status.hidden = false;
      message.textContent = snapshotFailureMessage(failure);
      retry.hidden = false;
    } finally {
      loadingSnapshot = false;
      clearTimeout(loading);
      document.removeEventListener('focusin', trackFocus, true);
      const stale = document.querySelector<HTMLElement>('[data-stale]')!;
      note(stale, staleMessage(model.snapshot.weekStart));
      updateDock();
    }
    const nextDiff = await weeklyRequest;
    clearTimeout(timeout);
    if (refreshController === controller) panels.setWeeklyDiff(nextDiff, conditions.activeSelection());
  }
  get('#snapshot-retry').addEventListener('click', (event) => { void loadSnapshot(true, event.detail === 0); });
  void loadSnapshot();
}
