import { computeConditionComposition, computeRawVsSelected, computeRegionalEcho } from '../lib/insights';
import { questionLink, withBase } from '../lib/links';
import { weeklyDiffSchema } from '../lib/schema';
import { selectQuotes } from '../lib/select';
import { conditionLabel, formatConditionInsight, formatRawComparison, formatRegionInsight, formatReturnBanner, formatWeeklyDiff, weeklyRegionAttributes, weeklySourceLink } from '../lib/v2-ui';
import type { WeeklyDiff } from '../lib/v2-contract';
import type { Selection, WorkspaceState } from '../lib/workspace';
import { note, type WorkspaceDom } from './workspace-dom';

export async function fetchWeeklyDiff(fallback: WeeklyDiff, signal: AbortSignal) {
  try {
    const response = await fetch(withBase('data/weekly-diff.json'), { signal, cache: 'no-cache' });
    if (response.ok) return weeklyDiffSchema.parse(await response.json());
  } catch {
    return fallback;
  }
  return fallback;
}

function textNode(tag: 'p' | 'span', text: string) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

export function bindV2Panels(model: WorkspaceDom, initialDiff: WeeklyDiff) {
  const { get } = model;
  const strip = get('#evidence-strip');
  const actions = get('.evidence-actions');
  const evidenceWeek = get<HTMLTimeElement>('#evidence-week');
  const conditionLine = get('#evidence-condition-line');
  const rawToggle = get('#raw-compare-toggle');
  const rawPanel = get('#raw-compare-panel');
  const rawStamp = get('#raw-compare-stamp');
  const rawSource = get<HTMLAnchorElement>('#raw-compare-source');
  const weeklyToggle = get('#weekly-diff-toggle');
  const weeklyPanel = get('#weekly-diff-panel');
  const weeklySource = get<HTMLAnchorElement>('#weekly-diff-panel .source-link');
  const banner = get('#weekly-return-banner');
  let weeklyDiff = initialDiff;

  function setOpen(button: HTMLElement, panel: HTMLElement, open: boolean) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  rawToggle.addEventListener('click', () => {
    const open = rawPanel.hidden;
    setOpen(rawToggle, rawPanel, open);
    rawToggle.textContent = open ? '사본 접기' : 'AI 원본 뜯어보기';
  });
  weeklyToggle.addEventListener('click', () => setOpen(weeklyToggle, weeklyPanel, weeklyPanel.hidden));
  get('#weekly-return-open').addEventListener('click', () => {
    setOpen(weeklyToggle, weeklyPanel, true);
    weeklyPanel.focus();
    model.persist();
  });

  function renderWeekly(selection: Selection) {
    const lines = formatWeeklyDiff(weeklyDiff, model.snapshot, selection);
    const regions = weeklyRegionAttributes(weeklyDiff, lines, model.snapshot, selection);
    weeklySource.href = weeklySourceLink(model.snapshot, selection.conditionSlugs, Boolean(regions[0]));
    weeklyPanel.replaceChildren(...lines.map((line, index) => {
      const element = textNode('p', line);
      const slug = regions[index];
      if (slug) element.setAttribute('data-region-insight', slug);
      if (index === lines.length - 1) element.append(weeklySource);
      return element;
    }));
  }

  function render(selection: Selection) {
    const { snapshot, state } = model;
    evidenceWeek.dateTime = snapshot.weekStart;
    evidenceWeek.textContent = `${snapshot.weekStart} 주`;
    const label = conditionLabel(snapshot, selection.conditionSlugs);
    const condition = formatConditionInsight(computeConditionComposition(snapshot, selection.conditionSlugs), label);
    const slug = selection.regionSlug;
    const region = slug && slug !== 'other' ? formatRegionInsight(computeRegionalEcho(snapshot, slug)) : null;
    note(conditionLine, condition ?? '');
    conditionLine.title = condition ?? '';
    let regionLine = strip.querySelector<HTMLParagraphElement>('#evidence-region-line');
    if (region) {
      if (!regionLine) {
        regionLine = document.createElement('p');
        regionLine.id = 'evidence-region-line';
        regionLine.className = 'evidence-line';
        actions.before(regionLine);
      }
      regionLine.textContent = region;
      regionLine.title = region;
      regionLine.setAttribute('data-region-insight', slug ?? '');
    } else regionLine?.remove();

    const ids = state.cards.map((card) => card?.id ?? null);
    const names = state.cards.flatMap((card) => card ? [card.name] : []);
    const raw = formatRawComparison(computeRawVsSelected(snapshot, selection, ids), names);
    const visibleStamp = textNode('span', raw.stamp.join(''));
    visibleStamp.setAttribute('aria-hidden', 'true');
    const accessibleStamp = textNode('span', raw.stampLabel);
    accessibleStamp.className = 'visually-hidden';
    rawStamp.replaceChildren(visibleStamp, accessibleStamp);
    get('#raw-compare-cards').textContent = raw.rawCards;
    note(get('#raw-compare-summary'), raw.summary);
    get('#raw-compare-selected').textContent = raw.selectedSummary;
    const evidence = [condition, region].flatMap((line, index) => {
      if (!line) return [];
      const element = textNode('p', line);
      if (index === 1 && slug) element.setAttribute('data-region-insight', slug);
      return [element];
    });
    get('#raw-compare-evidence').replaceChildren(...evidence);
    const primary = snapshot.conditions.find(({ slug }) => slug === selection.conditionSlugs[0]);
    rawSource.href = questionLink(primary?.slug ?? null);
    rawSource.textContent = `근거: ${snapshot.weekStart} 주 GenRank 원본 질문 보기`;
    renderWeekly(selection);
  }

  function showReturn(state: WorkspaceState, selection: Selection) {
    const { snapshot } = model;
    if (!state.savedWeekStart || state.savedWeekStart === snapshot.weekStart) return false;
    const defaults = selectQuotes(snapshot, { ...selection, excludePlatforms: false }).cards;
    const defaultIds = defaults.flatMap((card) => card && card.source !== 'manual' ? [card.id] : []);
    const savedIds = state.savedCardIds ?? state.cards.flatMap((card) => card?.id ? [card.id] : []);
    const message = formatReturnBanner(state.savedWeekStart, savedIds, snapshot.weekStart, defaultIds,
      conditionLabel(snapshot, selection.conditionSlugs));
    get('#weekly-return-message').textContent = message;
    banner.hidden = false;
    return true;
  }

  return {
    render, showReturn,
    setWeeklyDiff(diff: WeeklyDiff, selection: Selection) {
      weeklyDiff = diff;
      renderWeekly(selection);
    },
  };
}
