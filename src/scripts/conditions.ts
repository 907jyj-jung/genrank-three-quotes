import { applySelection, hasCall, regionGroups, sameSelection, type Selection, type WorkspaceState } from '../lib/workspace';
import { note, type WorkspaceDom } from './workspace-dom';

export function bindConditions(model: WorkspaceDom, refresh: () => void, preview: () => void) {
  const { get, all } = model;
  const region = get<HTMLSelectElement>('#region');
  const prompt = get('#keep-records');
  let pending: { previous: WorkspaceState; selection: Selection; message: string; preset: boolean } | null = null;
  const activeSelection = () => pending?.selection ?? model.state.selection;

  function render(rebuild = false) {
    const selection = activeSelection();
    const { snapshot } = model;
    if (rebuild) {
      const choices = snapshot.conditions.map(({ slug, label }) => {
        const row = document.createElement('label');
        row.className = 'check-row condition-choice';
        const input = document.createElement('input');
        Object.assign(input, { type: 'checkbox', name: 'condition', value: slug });
        row.append(input, document.createTextNode(` ${label}`));
        return row;
      });
      get('#condition-options').replaceChildren(...choices);
      const groups = regionGroups(snapshot.regions).map(([name, regions]) => {
        const group = document.createElement('optgroup');
        group.label = name;
        group.append(...regions.map(({ name, slug }) => new Option(name, slug)));
        return group;
      });
      region.replaceChildren(new Option('지역 선택 안 함', ''), ...groups, new Option('목록에 없는 지역', 'other'));
    }
    for (const input of all<HTMLInputElement>('input[name="condition"]')) {
      input.checked = selection.conditionSlugs.includes(input.value);
    }
    if (selection.regionSlug && !Array.from(region.options).some(({ value }) => value === selection.regionSlug)) {
      region.add(new Option('저장한 지역 (이번 주 측정 없음)', selection.regionSlug), region.options.length - 1);
    }
    region.value = selection.regionSlug ?? '';
    get<HTMLInputElement>('input[name="platforms"]').checked = selection.excludePlatforms;
    const labels = selection.conditionSlugs.map((slug) => snapshot.conditions.find((option) => option.slug === slug)?.label);
    get('#condition-current').textContent = [...labels, region.value ? region.selectedOptions[0].text : '',
      selection.excludePlatforms ? '중개 앱 빼기' : ''].filter(Boolean).join(', ') || '선택한 조건 없음';
  }

  function ask(previous: WorkspaceState, selection: Selection, message = '', preset = false) {
    pending = { previous, selection, message, preset };
    const count = previous.calls.filter(hasCall).length;
    get('#keep-question').textContent = count
      ? `적어 둔 견적 ${count}건이 있습니다. 기록이 있는 장은 그대로 둘까요?`
      : previous.decided !== null ? '정해 둔 업체가 있습니다. 그 장을 그대로 둘까요?'
        : '저장한 작업이 있습니다. 이 페이지의 조건으로 시작하면서 기존 기록을 유지할까요?';
    get('#keep-extra').hidden = !selection.excludePlatforms || !previous.cards.some((card, slot) =>
      card?.kind === 'platform' && (hasCall(previous.calls[slot]) || previous.decided === slot));
    prompt.hidden = false;
    render();
    preview();
    if (!preset) get('#keep-yes').focus();
  }

  function finish(previous: WorkspaceState, selection: Selection, keep: boolean, message: string, preset = false) {
    const restored = keep && preset && sameSelection(previous.selection, selection);
    model.state = restored ? { ...previous, selection } : applySelection(model.snapshot, previous, selection, keep);
    pending = null;
    prompt.hidden = true;
    const summary = restored ? '기존 기록을 불러왔습니다.' : selection.conditionSlugs.length
      ? '세 곳을 새로 골랐습니다.' : '이사 종류를 하나 고르면 문의처 세 곳이 나옵니다.';
    note(get('#condition-feedback'), [message, summary].filter(Boolean).join(' '));
    render();
    refresh();
    model.persist('conditions');
    model.announce([message, summary].filter(Boolean).join(' '));
  }

  get('#condition-form').addEventListener('change', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement)) return;
    const previous = pending?.previous ?? model.state;
    const selection: Selection = { ...(pending?.selection ?? model.state.selection) };
    let removed = '';
    if (input.name === 'condition' && input instanceof HTMLInputElement) {
      selection.conditionSlugs = selection.conditionSlugs.filter((slug) => slug !== input.value);
      if (input.checked) selection.conditionSlugs.push(input.value);
      if (selection.conditionSlugs.length > 2) {
        const slug = selection.conditionSlugs.shift();
        const old = model.snapshot.conditions.find((row) => row.slug === slug);
        removed = `먼저 고른 ‘${old?.label ?? '이사 조건'}’ 선택을 해제했습니다.`;
      }
    } else if (input.name === 'region') selection.regionSlug = input.value || null;
    else if (input.name === 'platforms' && input instanceof HTMLInputElement) selection.excludePlatforms = input.checked;
    if (sameSelection(previous.selection, selection) && !pending?.preset) {
      pending = null;
      prompt.hidden = true;
      render();
      preview();
      return;
    }
    if (previous.calls.some(hasCall) || previous.decided !== null || pending?.preset) {
      ask(previous, selection, removed || pending?.message, pending?.preset);
      get('#keep-yes').focus();
      note(get('#condition-feedback'), removed);
      if (removed) model.announce(removed);
    } else finish(previous, selection, false, removed);
  });

  for (const [id, keep] of [['#keep-yes', true], ['#keep-no', false]] as const) {
    get(id).addEventListener('click', () => {
      if (!pending) return;
      const { previous, selection, message, preset } = pending;
      finish(previous, selection, keep, message, preset && keep);
      const conditionDetails = get<HTMLDetailsElement>('#condition-details');
      if (matchMedia('(min-width: 800px)').matches && conditionDetails.open) get('#condition-options input')?.focus();
      else get('#condition-summary').focus();
    });
  }
  return { render, ask, finish, activeSelection, pending: () => pending !== null, pendingState: () => pending?.previous };
}
