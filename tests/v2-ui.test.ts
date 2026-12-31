import { describe, expect, it } from 'vitest';
import rawSnapshot from '../data/snapshot.json';
import comparedFixture from '../fixtures/v2/weekly-diff.compared.example.json';
import emptyFixture from '../fixtures/v2/weekly-diff.empty.example.json';
import { computeConditionComposition, computeRawVsSelected, computeRegionalEcho } from '../src/lib/insights';
import { snapshotSchema, weeklyDiffSchema } from '../src/lib/schema';
import { selectQuotes } from '../src/lib/select';
import { saveWorkspace } from '../src/lib/storage';
import {
  conditionLabel, formatConditionInsight, formatRawComparison, formatRegionInsight, formatReturnBanner, formatWeeklyDiff,
} from '../src/lib/v2-ui';
import { initialState, restoreState, type Selection } from '../src/lib/workspace';

const snapshot = snapshotSchema.parse(rawSnapshot);
const small = 'logistics-moving-transactional-small-moving';
const packing = 'logistics-moving-transactional-packing-moving';
const selection: Selection = { conditionSlugs: [small], regionSlug: null, excludePlatforms: false };
const empty = weeklyDiffSchema.parse(emptyFixture);
const { _exampleNote, ...comparedData } = comparedFixture;
const compared = weeklyDiffSchema.parse(comparedData);

describe('evidence sentences', () => {
  it('uses the shorter sentence at the halfway threshold and both counts below it', () => {
    const stat = { totalMentions: 10, platformMentions: 5, moverMentions: 5, platformPct: 50, moverPct: 50 };
    expect(formatConditionInsight({ ...stat, slug: small, label: '원룸·소형 이사', trials: 24 }))
      .toBe('원룸·소형 이사 AI 언급 10건 중 5건(50.0%)이 중개 앱입니다.');
    expect(formatConditionInsight({ ...stat, platformPct: 40, platformMentions: 4, moverPct: 60, moverMentions: 6 }, '포장이사'))
      .toBe('포장이사 AI 언급 10건 중 실제 이사업체가 6건(60.0%), 중개 앱이 4건(40.0%)입니다.');
    expect(formatConditionInsight({ ...stat, platformPct: null }, '포장이사')).toBeNull();
    expect(formatConditionInsight({ ...stat, totalMentions: 0 }, '포장이사')).toBeNull();
  });

  it('uses the combined composition and comma-separated labels for two conditions', () => {
    const slugs = [small, packing];
    const sentence = formatConditionInsight(computeConditionComposition(snapshot, slugs), conditionLabel(snapshot, slugs));
    expect(sentence).toMatch(/^원룸·소형 이사, 포장이사, 가격 우선 AI 언급/);
  });

  it('describes one region including the zero-local case and skips absent or empty data', () => {
    const gangneung = computeRegionalEcho(snapshot, 'gangneung')!;
    expect(formatRegionInsight(gangneung))
      .toBe('강릉시 질문 언급 31건 중 7건(22.6%)이 지역 고유 업체, 29건(93.5%)이 중개 앱입니다.');
    expect(formatRegionInsight(computeRegionalEcho(snapshot, 'busan')))
      .toBe('부산광역시 질문 언급 19건은 모두 전국 질문에도 나온 브랜드이고, 그중 13건(68.4%)이 중개 앱입니다.');
    expect(formatRegionInsight(null)).toBeNull();
    expect(formatRegionInsight(computeRegionalEcho(snapshot, ''))).toBeNull();
    expect(formatRegionInsight(computeRegionalEcho(snapshot, 'other'))).toBeNull();
    expect(formatRegionInsight({ ...gangneung, slug: 'other' })).toBeNull();
    expect(formatRegionInsight({ ...gangneung, totalMentions: 0 })).toBeNull();
    expect(formatRegionInsight({ ...gangneung, platformPct: null })).toBeNull();
  });
});

describe('raw comparison', () => {
  it('reports the reduced overlap and formats card counts and stamps', () => {
    const result = formatRawComparison(computeRawVsSelected(snapshot, selection));
    expect(result.summary).toBe('필터 없는 AI 세 곳의 겹침은 51.7%입니다. 견적 세 장에서는 4.0%로 줄었습니다.');
    expect(result.stamp).toEqual(['중개 앱 3/3 · 겹침 51.7% → 4.0%']);
    expect(result.rawCards).toContain('짐싸(중개 12/24)');
    expect(result.selectedSummary).toContain('국가대표로지스(3/24)');
  });

  it.each(['moving-companies-trusted-ko', 'moving-services-long-distance-moves-ko'])(
    'explains concentration and omits missing overlap for %s', (slug) => {
      const diff = computeRawVsSelected(snapshot, { conditionSlugs: [slug] });
      expect(formatRawComparison(diff).summary)
        .toBe(`이 조건은 AI 답변이 세 업체에 집중돼 있습니다(겹침 ${diff.rawAvgOverlapPct?.toFixed(1)}%). 한 장 바꾸기로 다른 업체를 넣어 보세요.`);
      const missing = formatRawComparison({ ...diff, rawAvgOverlapPct: null });
      expect(missing.summary).toBe('이 조건은 AI 답변이 세 업체에 집중돼 있습니다. 한 장 바꾸기로 다른 업체를 넣어 보세요.');
      expect(missing.stamp).toEqual([`중개 앱 0/3 · 겹침 기록 없음 → ${diff.selectedAvgOverlapPct?.toFixed(1)}%`]);
    },
  );

  it('derives the stamp and its accessible text from the insight values', () => {
    const diff = computeRawVsSelected(snapshot, selection);
    const original = formatRawComparison(diff);
    expect(original.stampLabel).toBe('중개 앱 3곳 중 3곳, 겹침 51.7%에서 4.0%로');
    const changed = formatRawComparison({ ...diff, rawPlatformCount: 1, rawAvgOverlapPct: 68.26, selectedAvgOverlapPct: 12.34 });
    expect(changed.stamp).toEqual(['중개 앱 1/3 · 겹침 68.3% → 12.3%']);
    expect(changed.stampLabel).toBe('중개 앱 3곳 중 1곳, 겹침 68.3%에서 12.3%로');
    expect(formatRawComparison(computeRawVsSelected(snapshot, { conditionSlugs: [packing] })).stamp)
      .toEqual(['중개 앱 1/3 · 겹침 75.2% → 61.0%']);
  });

  it('keeps the raw figures when excluding platforms and accounts for changed card IDs', () => {
    const filtered = { ...selection, excludePlatforms: true };
    const cards = selectQuotes(snapshot, filtered).cards;
    const currentIds = cards.map((card) => card && card.source !== 'manual' ? card.id : null);
    const before = formatRawComparison(computeRawVsSelected(snapshot, selection));
    const diff = computeRawVsSelected(snapshot, filtered, currentIds);
    const after = formatRawComparison(diff);
    expect(after.rawCards).toBe(before.rawCards);
    expect(after.stamp[0].split(' → ')[0]).toBe(before.stamp[0].split(' → ')[0]);
    expect(after.stamp).toEqual([`중개 앱 3/3 · 겹침 51.7% → ${diff.selectedAvgOverlapPct?.toFixed(1)}%`]);
    expect(after.selectedSummary).not.toContain('중개 ');
    expect(after.selectedSummary).not.toBe(before.selectedSummary);
    expect(formatRawComparison({ ...diff, selectedAvgOverlapPct: 60 }).summary)
      .toBe('필터 없는 AI 세 곳의 겹침은 51.7%입니다. 현재 견적 세 장은 60.0%입니다.');
    expect(formatRawComparison(computeRawVsSelected(snapshot, filtered, []), ['직접 넣은 업체']).selectedSummary)
      .toContain('직접 넣은 업체');
  });
});

describe('weekly changes', () => {
  it('announces the initial recording week and next refresh', () => {
    expect(formatWeeklyDiff(empty, snapshot, selection)).toEqual([
      '2026-12-27 주부터 주간 변화를 기록합니다. 다음 갱신(2027-01-05 화)부터 지난주와 달라진 세 장이 열립니다.',
    ]);
  });

  it('formats additions, removals, retained counts and condition changes', () => {
    const lines = formatWeeklyDiff(compared, snapshot, selection);
    expect(lines).toContain('새로 들어온 곳: 로젠 이사 3/24');
    expect(lines).toContain('빠진 곳: 통인 익스프레스 2/24');
    expect(lines).toContain('그대로 남은 곳: 짐싸 12/24 → 12/24, 국가대표로지스 3/24 → 3/24');
    expect(lines).toContain('조건 질문의 중개 앱 비중 변화 -3.3%p');
    expect(lines).toContain('조건 질문의 언급 업체 변동률 0.0%');
    expect(formatWeeklyDiff(compared, snapshot, { ...selection, regionSlug: 'other' })).toEqual(lines);
    expect(formatWeeklyDiff(compared, snapshot, { ...selection, regionSlug: 'asan' })).toEqual(lines);
  });

  it('reads only the selected region’s changes', () => {
    const gangneung = formatWeeklyDiff(compared, snapshot, { ...selection, regionSlug: 'gangneung' }).join('\n');
    expect(gangneung).toContain('로젠이사 507팀 2/24 → 2/24');
    expect(gangneung).toContain('강릉시 질문의 중개 앱 비중 변화 0.0%p');
    expect(gangneung).not.toMatch(/부산|영구이사|통인 익스프레스/);
    const busan = formatWeeklyDiff(compared, snapshot, { ...selection, regionSlug: 'busan' }).join('\n');
    expect(busan).toContain('영구이사 4/24 → 4/24');
    expect(busan).toContain('부산광역시 질문의 중개 앱 비중 변화 0.0%p');
    expect(busan).not.toMatch(/강릉|로젠이사 507팀/);
  });

  it('shows a return message only for a different saved week and compares ID sets', () => {
    const label = '원룸·소형 이사';
    expect(formatReturnBanner('2026-12-20', ['a', 'b', 'c', 'c'], '2026-12-27', ['d', 'b', 'a'], label))
      .toBe('2026-12-20 주에 저장한 ‘원룸·소형 이사’ 조건의 기록을 불러왔습니다. 2026-12-27 주 기본 선택과 비교하면 견적 장 1개가 달라졌습니다.');
    expect(formatReturnBanner('2026-12-20', ['a', 'b'], '2026-12-27', ['b', 'a'], label)).toContain('견적 장이 그대로입니다.');
    expect(formatReturnBanner('2026-12-27', ['a'], '2026-12-27', ['b'], label)).toBeNull();
    expect(formatReturnBanner(undefined, undefined, '2026-12-27', ['a'], label)).toBeNull();
  });

  it('preserves the saved week on restore and records the current week and IDs on write', () => {
    const state = initialState(selection, selectQuotes(snapshot, selection).cards);
    const restored = restoreState(JSON.stringify({ ...state, savedWeekStart: '2026-12-20', savedCardIds: ['old'] }), snapshot)!;
    expect(restored.savedWeekStart).toBe('2026-12-20');
    expect(restored.savedCardIds).toEqual(['old']);
    let value = '';
    saveWorkspace({ setItem: (_, json) => { value = json; } }, restored, snapshot.weekStart);
    expect(restoreState(value)).toMatchObject({
      savedWeekStart: snapshot.weekStart, savedCardIds: state.cards.map((card) => card?.id),
    });
  });
});
