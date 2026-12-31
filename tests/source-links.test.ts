import { afterEach, describe, expect, it, vi } from 'vitest';
import rawSnapshot from '../data/snapshot.json';
import comparedFixture from '../fixtures/v2/weekly-diff.compared.example.json';
import boxSideTemplate from '../src/components/BoxSide.astro?raw';
import workspaceTemplate from '../src/components/Workspace.astro?raw';
import methodTemplate from '../src/pages/method.astro?raw';
import { buildEmptyWeeklyDiff } from '../src/lib/insights';
import { categoryLink, questionLink } from '../src/lib/links';
import { renderSourceLink } from '../src/lib/render-source-link';
import { snapshotSchema, weeklyDiffSchema } from '../src/lib/schema';
import { initialState, type Selection } from '../src/lib/workspace';
import { bindBoxSide } from '../src/scripts/box-side';
import { bindV2Panels } from '../src/scripts/v2-panels';
import type { WorkspaceDom } from '../src/scripts/workspace-dom';

const snapshot = snapshotSchema.parse(rawSnapshot);
const { _exampleNote, ...comparedData } = comparedFixture;
const compared = weeklyDiffSchema.parse(comparedData);
const empty = buildEmptyWeeklyDiff(snapshot.weekStart);
const small = snapshot.conditions.find(({ slug }) => slug === 'logistics-moving-transactional-small-moving')!;
const packing = snapshot.conditions.find(({ slug }) => slug === 'logistics-moving-transactional-packing-moving')!;
const selection: Selection = { conditionSlugs: [small.slug], regionSlug: null, excludePlatforms: false };

// Only the DOM methods used by the panel renderers are needed for these unit tests.
class Element {
  textContent = '';
  innerHTML = '';
  dateTime = '';
  href = '';
  hidden = false;
  children: Element[] = [];

  addEventListener() {}
  querySelector() { return null; }
  before() {}
  remove() {}
  setAttribute() {}
  append(child: Element) { this.children.push(child); }
  replaceChildren(...children: Element[]) { this.children = children; }
}

function workspaceDom() {
  const elements = new Map<string, Element>();
  const get = (selector: string) => {
    if (!elements.has(selector)) elements.set(selector, new Element());
    return elements.get(selector)!;
  };
  const model = { get, snapshot, state: initialState(selection, [null, null, null]) } as unknown as WorkspaceDom;
  return { model, get };
}

function expectSource(html: string, href: string) {
  expect(html).toMatch(/<a\b[^>]*><span>원본<\/span><\/a>/);
  expect(html).toContain(`href="${href}" target="_blank" rel="noopener"`);
  expect(html).toMatch(/aria-label="[^"]*원본"/);
}

afterEach(() => vi.unstubAllGlobals());

describe('GenRank sources and measurement week', () => {
  it('renders the selected regional source in the box credit and updates it for a new snapshot', () => {
    const { model, get } = workspaceDom();
    const render = bindBoxSide(model);
    const box = get('#box-side');
    render(null);
    expect(box.hidden).toBe(true);
    for (const slug of ['suncheon', 'busan']) {
      const region = snapshot.regions.find((row) => row.slug === slug)!;
      render(region.slug);
      expect(box.hidden).toBe(false);
      expectSource(box.innerHTML.match(/<p class="box-side-credit">.*<\/p>/)![0], questionLink(region.questionSlug));
    }
    model.snapshot = { ...snapshot, regions: snapshot.regions.map((region) =>
      region.slug === 'busan' ? { ...region, questionSlug: '' } : region) };
    render('busan');
    expectSource(box.innerHTML.match(/<p class="box-side-credit">.*<\/p>/)![0], categoryLink());
  });

  it('places category sources beside the overall statistics and the method records', () => {
    for (const [template, label] of [
      [boxSideTemplate, '전체 지역 통계'],
      [methodTemplate, '이사 질문 기록'],
      [methodTemplate, '전국 및 지역 질문 기록'],
      [methodTemplate, '전체 주간 변화 기록'],
    ]) {
      expect(template).toContain(`renderSourceLink(categoryLink(), '${label}')`);
      expectSource(renderSourceLink(categoryLink(), label), categoryLink());
    }
    expect(boxSideTemplate).toMatch(/data-box-side-evidence>\{evidence\}.*renderSourceLink/);
    expect(methodTemplate).toContain('renderSourceLink(questionLink(slug), `${label} 주간 변화 기록`)');
    expectSource(renderSourceLink(questionLink(small.slug), `${small.label} 주간 변화 기록`), questionLink(small.slug));
  });

  it('retains the weekly source after each redraw and links a question only for a single condition without regional figures', () => {
    vi.stubGlobal('document', { createElement: () => new Element() });
    const { model, get } = workspaceDom();
    const panels = bindV2Panels(model, empty);
    const source = get('#weekly-diff-panel .source-link');
    const panel = get('#weekly-diff-panel');
    expect(workspaceTemplate).toContain("renderSourceLink(weeklySource, '주간 변화')");
    expectSource(renderSourceLink(questionLink(small.slug), '주간 변화'), questionLink(small.slug));

    for (const [diff, conditionSlugs, regionSlug, href] of [
      [empty, [small.slug], 'gangneung', questionLink(small.slug)],
      [compared, [small.slug], null, questionLink(small.slug)],
      [compared, [small.slug], 'gangneung', categoryLink()],
      [compared, [small.slug], 'asan', questionLink(small.slug)],
      [compared, [small.slug, packing.slug], null, categoryLink()],
      [empty, [packing.slug], null, questionLink(packing.slug)],
      [empty, [], null, categoryLink()],
    ] as const) {
      panels.setWeeklyDiff(diff, { ...selection, conditionSlugs: [...conditionSlugs], regionSlug });
      expect(panel.children.flatMap((child) => child.children)).toEqual([source]);
      expect(source.href).toBe(href);
    }
    model.snapshot = { ...snapshot, conditions: snapshot.conditions.filter(({ slug }) => slug !== small.slug) };
    panels.setWeeklyDiff(empty, selection);
    expect(source.href).toBe(categoryLink());
  });

  it('updates the evidence week when the snapshot changes', () => {
    vi.stubGlobal('document', { createElement: () => new Element() });
    const { model, get } = workspaceDom();
    const panels = bindV2Panels(model, empty);
    const time = get('#evidence-week');
    expect(workspaceTemplate).toContain('<time id="evidence-week" datetime={snapshot.weekStart}>{snapshot.weekStart} 주</time>');
    for (const weekStart of [snapshot.weekStart, '2027-01-03']) {
      model.snapshot = { ...snapshot, weekStart };
      panels.render(selection);
      expect(time.dateTime).toBe(weekStart);
      expect(time.textContent).toBe(`${weekStart} 주`);
    }
  });
});
