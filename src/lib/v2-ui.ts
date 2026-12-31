import { conditionKey } from './insights';
import { categoryLink, questionLink } from './links';
import type { Snapshot } from './schema';
import type { SelectionInput } from './select';
import type { CardChange, CompositionStat, ConditionInsight, InsightCard, RawVsSelectedDiff, RegionInsight, WeeklyDiff } from './v2-contract';

export const OVERLAP_DESCRIPTION = '겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)';

export function conditionLabel(snapshot: Snapshot, slugs: readonly string[]) {
  return slugs.flatMap((slug) => {
    const condition = snapshot.conditions.find((row) => row.slug === slug);
    return condition ? [condition.label] : [];
  }).join(', ');
}

export function formatConditionInsight(stat: ConditionInsight): string | null;
export function formatConditionInsight(stat: CompositionStat, label: string): string | null;
export function formatConditionInsight(stat: CompositionStat | ConditionInsight, label?: string) {
  const { totalMentions, platformMentions, moverMentions, platformPct, moverPct } = stat;
  if (platformPct === null || totalMentions === 0) return null;
  const name = label ?? ('label' in stat ? stat.label : '');
  const intro = `${name} AI 언급 ${totalMentions}건 중`;
  const platforms = `${platformMentions}건(${platformPct.toFixed(1)}%)`;
  if (platformPct >= 50) return `${intro} ${platforms}이 중개 앱입니다.`;
  return `${intro} 실제 이사업체가 ${moverMentions}건(${(moverPct ?? 100 - platformPct).toFixed(1)}%), 중개 앱이 ${platforms}입니다.`;
}

export function formatRegionInsight(region: RegionInsight | null) {
  if (!region || !region.slug || region.slug === 'other' || region.totalMentions === 0 || region.platformPct === null) return null;
  const intro = `${region.name} 질문 언급 ${region.totalMentions}건`;
  const platforms = `${region.platformMentions}건(${region.platformPct.toFixed(1)}%)이 중개 앱입니다.`;
  if (region.zeroLocalOnly) return `${intro}은 모두 전국 질문에도 나온 브랜드이고, 그중 ${platforms}`;
  return `${intro} 중 ${region.localOnlyMentions}건(${(region.localOnlyPct ?? 0).toFixed(1)}%)이 지역 고유 업체, ${platforms}`;
}

function formatCards(cards: readonly InsightCard[]) {
  return cards.map((card) => `${card.name}(${card.isPlatform ? '중개 ' : ''}${card.mentions}/${card.trials})`).join(', ');
}

export function formatRawComparison(diff: RawVsSelectedDiff, selectedNames?: readonly string[]) {
  const raw = diff.rawAvgOverlapPct?.toFixed(1);
  const selected = diff.selectedAvgOverlapPct?.toFixed(1);
  const total = diff.rawCards.length;
  const rawValue = raw === undefined ? '기록 없음' : raw + '%';
  const selectedValue = selected === undefined ? '기록 없음' : selected + '%';
  const stamp = [`중개 앱 ${diff.rawPlatformCount}/${total} · 겹침 ${rawValue} → ${selectedValue}`];
  const stampLabel = `중개 앱 ${total}곳 중 ${diff.rawPlatformCount}곳, ` +
    (raw === undefined || selected === undefined
      ? `겹침 필터 없는 AI 세 곳 ${rawValue}, 견적 세 장 ${selectedValue}`
      : `겹침 ${rawValue}에서 ${selectedValue}로`);
  let summary = '';
  if (diff.concentrated) {
    const overlap = raw === undefined ? '' : `(겹침 ${raw}%)`;
    summary = `이 조건은 AI 답변이 세 업체에 집중돼 있습니다${overlap}. 한 장 바꾸기로 다른 업체를 넣어 보세요.`;
  } else if (diff.rawAvgOverlapPct !== null && diff.selectedAvgOverlapPct !== null) {
    const intro = `필터 없는 AI 세 곳의 겹침은 ${raw}%입니다.`;
    summary = diff.selectedAvgOverlapPct < diff.rawAvgOverlapPct
      ? `${intro} 견적 세 장에서는 ${selected}%로 줄었습니다.`
      : `${intro} 현재 견적 세 장은 ${selected}%입니다.`;
  }
  const selectedCards = selectedNames?.join(', ') ?? formatCards(diff.selectedCards);
  return {
    stamp, stampLabel, summary,
    rawCards: formatCards(diff.rawCards) || '이 조건의 원본 업체 기록이 없습니다.',
    selectedSummary: selectedCards ? `현재 견적 세 장: ${selectedCards}` : '현재 견적 장에 넣은 업체가 없습니다.',
  };
}

function formatChanges(cards: readonly CardChange[]) {
  return cards.map(({ name, previousMentions, currentMentions, trials }) => {
    const counts = [previousMentions, currentMentions].flatMap((count) => count === null ? [] : [`${count}/${trials}`]);
    return counts.length ? `${name} ${counts.join(' → ')}` : name;
  }).join(', ');
}

function signedDelta(delta: number) {
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%p`;
}

export function formatWeeklyDiff(diff: WeeklyDiff, snapshot: Snapshot, selection: SelectionInput): string[] {
  if (diff.status === 'empty') {
    return [`${diff.currentWeek} 주부터 주간 변화를 기록합니다. 다음 갱신(${diff.nextRefreshDate} 화)부터 지난주와 달라진 세 장이 열립니다.`];
  }
  const key = conditionKey(snapshot, selection.conditionSlugs);
  const condition = Object.hasOwn(diff.byCondition, key) ? diff.byCondition[key] : undefined;
  if (!condition) return ['이 조건의 주간 비교 기록이 없습니다.'];
  const slug = selection.regionSlug;
  const regionName = slug && slug !== 'other' && Object.hasOwn(condition.byRegion, slug)
    ? snapshot.regions.find((row) => row.slug === slug)?.name : undefined;
  const region = regionName && slug ? condition.byRegion[slug] : undefined;
  const { added, removed, kept } = region ?? condition;
  const lines = [
    `${diff.previousWeek} 주에서 ${diff.currentWeek} 주까지${regionName ? ` (${regionName})` : ''}`,
    `새로 들어온 곳: ${formatChanges(added) || '없음'}`,
    `빠진 곳: ${formatChanges(removed) || '없음'}`,
    `그대로 남은 곳: ${formatChanges(kept) || '없음'}`,
  ];
  if (condition.platformPctDelta !== null) lines.push(`조건 질문의 중개 앱 비중 변화 ${signedDelta(condition.platformPctDelta)}`);
  if (regionName && region && region.platformPctDelta !== null) {
    lines.push(`${regionName} 질문의 중개 앱 비중 변화 ${signedDelta(region.platformPctDelta)}`);
  }
  if (condition.mentionSetChurnPct !== null) lines.push(`조건 질문의 언급 업체 변동률 ${condition.mentionSetChurnPct.toFixed(1)}%`);
  return lines;
}

export function weeklyRegionAttributes(diff: WeeklyDiff, lines: readonly string[], snapshot: Snapshot, selection: SelectionInput): (string | undefined)[] {
  const slug = selection.regionSlug;
  if (diff.status !== 'compared' || !slug || slug === 'other') return lines.map(() => undefined);
  const key = conditionKey(snapshot, selection.conditionSlugs);
  const condition = Object.hasOwn(diff.byCondition, key) ? diff.byCondition[key] : undefined;
  const region = snapshot.regions.find((row) => row.slug === slug);
  if (!condition || !region?.name || !Object.hasOwn(condition.byRegion, slug)) return lines.map(() => undefined);
  return lines.map((line, index) =>
    index === 0 || line.startsWith(region.name + ' 질문의 중개 앱 비중 변화 ') ? slug : undefined);
}

export function weeklySourceLink(snapshot: Snapshot, conditionSlugs: readonly string[], showsRegionalData: boolean) {
  if (conditionSlugs.length !== 1 || showsRegionalData) return categoryLink();
  const condition = snapshot.conditions.find(({ slug }) => slug === conditionSlugs[0]);
  return questionLink(condition?.slug ?? null);
}

export function formatReturnBanner(
  savedWeekStart: string | undefined, savedCardIds: readonly string[] | undefined,
  currentWeekStart: string, currentDefaultCardIds: readonly string[], label: string,
) {
  if (!savedWeekStart || savedWeekStart === currentWeekStart) return null;
  const saved = new Set(savedCardIds);
  const current = new Set(currentDefaultCardIds);
  const added = [...current].filter((id) => !saved.has(id)).length;
  const removed = [...saved].filter((id) => !current.has(id)).length;
  const changed = Math.max(added, removed);
  const subject = label ? `‘${label}’ 조건의` : '이 조건의';
  const change = changed ? `견적 장 ${changed}개가 달라졌습니다.` : '견적 장이 그대로입니다.';
  return `${savedWeekStart} 주에 저장한 ${subject} 기록을 불러왔습니다. ${currentWeekStart} 주 기본 선택과 비교하면 ${change}`;
}
