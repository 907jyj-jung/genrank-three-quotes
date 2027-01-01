import { nationalMentionFamilies } from './insights';
import type { Snapshot, SnapshotEntity } from './schema';

export const BOX_SIDE_LEGEND = '큰 글씨는 이 지역 질문에서만 나온 이사업체입니다.';
export const BOX_SIDE_SOURCE = '출처: GenRank.com';

const EMPTY_BOX_SIDE = '이 지역 질문에서는 이 지역에서만 나온 이사업체 이름이 없습니다.';
const byName = (a: string, b: string) => a.localeCompare(b, 'ko');

function isLocalOnlyMover(entity: SnapshotEntity, nationalFamilies: ReadonlySet<string>) {
  return entity.kind === 'mover' && !nationalFamilies.has(entity.family);
}

export function computeBoxSide(snapshot: Snapshot, regionSlug: string | null) {
  if (!regionSlug || regionSlug === 'other') return null;
  const region = snapshot.regions.find(({ slug }) => slug === regionSlug);
  if (!region) return null;

  const nationalFamilies = nationalMentionFamilies(snapshot);
  const center = new Map<string, string>();
  const edge = new Map<string, string>();
  let localMentions = 0;
  let totalMentions = 0;
  for (const [id, count] of Object.entries(region.mentions)) {
    if (!count) continue;
    totalMentions += count;
    const entity = snapshot.entities[id];
    if (!entity) continue;
    const localMover = isLocalOnlyMover(entity, nationalFamilies);
    if (localMover) localMentions += count;

    const group = localMover ? center : edge;
    const { family, displayName } = entity;
    const name = group.get(family);
    if (name === undefined || byName(displayName, name) < 0) group.set(family, displayName);
  }
  for (const family of center.keys()) edge.delete(family);

  return {
    slug: region.slug,
    name: region.name,
    title: `${region.name} 상자 옆면`,
    week: `${snapshot.weekStart} 주 측정`,
    centerNames: [...center.values()].sort(byName),
    edgeNames: [...edge.values()].sort(byName),
    localMentions,
    totalMentions,
    fact: center.size
      ? `${region.name} 질문에서만 나온 이사업체 이름 ${center.size}곳 · 언급 ${localMentions}/${totalMentions}건`
      : EMPTY_BOX_SIDE,
  };
}

export type BoxSide = NonNullable<ReturnType<typeof computeBoxSide>>;

export function computeLocalOnlyExpressSummary(snapshot: Snapshot) {
  const nationalFamilies = nationalMentionFamilies(snapshot);
  const local = new Set<string>();
  const express = new Set<string>();
  for (const { mentions } of snapshot.regions) {
    for (const [id, count] of Object.entries(mentions)) {
      if (!count) continue;
      const entity = snapshot.entities[id];
      if (!entity || !isLocalOnlyMover(entity, nationalFamilies)) continue;
      local.add(entity.family);
      if (entity.displayName.includes('익스프레스')) express.add(entity.family);
    }
  }
  const localCount = local.size;
  const expressCount = express.size;
  return {
    regionCount: snapshot.regions.length,
    localCount,
    expressCount,
    percentage: localCount ? Math.round(expressCount * 1000 / localCount) / 10 : null,
  };
}

export function formatLocalOnlyExpressSummary({ regionCount, localCount, expressCount, percentage }: ReturnType<typeof computeLocalOnlyExpressSummary>) {
  return percentage === null ? null
    : `${regionCount}개 지역 전체로 보면, 지역에서만 나온 이사업체 ${localCount}곳 중 ${expressCount}곳(${percentage.toFixed(1)}%)은 이름에 '익스프레스'가 들어간다`;
}

export interface HomeFact {
  headline: string;
  note: string | null;
}

export function parseHomeFact(source: string | undefined): HomeFact | null {
  if (!source?.trim()) return null;
  try {
    const data: unknown = JSON.parse(source);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const { headline, headlineNote } = data as Record<string, unknown>;
    const trimmedHeadline = typeof headline === 'string' ? headline.trim() : '';
    if (!trimmedHeadline) return null;
    const trimmedNote = typeof headlineNote === 'string' ? headlineNote.trim() : '';
    return {
      headline: trimmedHeadline,
      note: trimmedNote || null,
    };
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function parseHomeFactHeadline(source: string | undefined): string | null {
  return parseHomeFact(source)?.headline ?? null;
}
