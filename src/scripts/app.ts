import builtSnapshot from '../../data/snapshot.json';
import { withBase } from '../lib/links';
import { snapshotSchema } from '../lib/schema';
import { selectQuotes, type Slot } from '../lib/select';
import { staleMessage } from '../lib/freshness';
import { initialState, restoreState, resolveCards, saveCard, SLOTS, STAGES, STORAGE_KEY, type Selection, type Stage } from '../lib/workspace';
import { bindCards } from './card-actions';
import { bindComparison } from './comparison';
import { bindConditions } from './conditions';
import { bindDecision } from './decision';
import { bindRequest } from './request-form';
import { note, type WorkspaceDom } from './workspace-dom';

const workspace = document.querySelector<HTMLElement>('[data-workspace]');
if (workspace) start(workspace);

function start(root: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => Array.from(root.querySelectorAll<T>(selector));
  const desktop = matchMedia('(min-width: 800px)');
  const conditionDetails = get<HTMLDetailsElement>('#condition-details');
  const live = get('#live-message');
  const snapshot = snapshotSchema.parse(builtSnapshot);
  const selection: Selection = JSON.parse(root.dataset.selection!);
  const isPreset = root.dataset.preset === 'true';
  let storageEnabled = true;
  let hasUserState = false;

  const model: WorkspaceDom = {
    root, get, all, snapshot,
    state: initialState(selection, selectQuotes(snapshot, selection).cards),
    persist(stage) {
      if (stage) model.state.stage = stage;
      hasUserState = true;
      if (!storageEnabled || conditions.pending()) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(model.state));
      } catch {
        storageFailure();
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

  function storageFailure() {
    storageEnabled = false;
    get('#storage-warning').hidden = false;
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

  let restored = null;
  try {
    restored = restoreState(localStorage.getItem(STORAGE_KEY));
  } catch {
    storageFailure();
  }
  if (restored) {
    hasUserState = true;
    if (isPreset) conditions.ask(restored, selection, '', true);
    else model.state = restored;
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

  async function loadSnapshot() {
    const status = get('#snapshot-status');
    const message = get('#snapshot-message');
    const retry = get('#snapshot-retry');
    const controller = new AbortController();
    const loading = window.setTimeout(() => {
      status.hidden = false;
      message.textContent = '최신 문의처 기록을 불러오고 있습니다.';
    }, 800);
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    status.hidden = true;
    retry.hidden = true;
    try {
      const response = await fetch(withBase('data/snapshot.json'), { signal: controller.signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('snapshot');
      const next = snapshotSchema.parse(await response.json());
      if (JSON.stringify(next) !== JSON.stringify(model.snapshot)) {
        model.snapshot = next;
        if (!hasUserState) model.state = initialState(selection, selectQuotes(next, selection).cards);
        const current = resolveCards(next, model.state);
        for (const slot of SLOTS) {
          const card = current[slot];
          if (card && card.source !== 'manual') model.state.cards[slot] = saveCard(card);
        }
        conditions.render(true);
        cards.render();
        comparison.render(true);
        decision();
        const week = document.querySelector<HTMLTimeElement>('[data-week]')!;
        week.dateTime = next.weekStart;
        week.textContent = `${next.weekStart} 주`;
      }
      status.hidden = true;
    } catch {
      status.hidden = false;
      message.textContent = '문의처 기록을 불러오지 못했습니다. 연결을 확인하고 다시 불러 주세요.';
      retry.hidden = false;
    } finally {
      clearTimeout(loading);
      clearTimeout(timeout);
      const stale = document.querySelector<HTMLElement>('[data-stale]')!;
      note(stale, staleMessage(model.snapshot.weekStart));
      updateDock();
    }
  }
  get('#snapshot-retry').addEventListener('click', loadSnapshot);
  void loadSnapshot();
}
