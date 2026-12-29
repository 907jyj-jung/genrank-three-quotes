import rawSnapshot from '../../data/snapshot.json';
import conditions from '../../data/conditions.json';
import { moverKeys } from './routes';
import { snapshotSchema } from './schema';
import type { Selection } from './workspace';

export const snapshot = snapshotSchema.parse(rawSnapshot);
export const keys = moverKeys(snapshot.entities);
export const defaultSelection: Selection = { conditionSlugs: [conditions.defaultSlug], regionSlug: null, excludePlatforms: false };
export type PageMeta = { title: string; description: string; path: string; image: string; imageTitle: string };

export const homeHeading = '이사 견적, 세 곳에 같은 조건으로 물어보세요.';
export const homeMeta: PageMeta = {
  title: '견적 세 장', description: '이사 조건을 고르고 견적 문의처 세 곳에 같은 요청서를 보내세요. 통화 견적을 적어 한 곳을 정할 수 있습니다.',
  path: '', image: 'page/home', imageTitle: homeHeading,
};
export const methodMeta: PageMeta = {
  title: '세 곳을 고르는 방법 | 견적 세 장', description: '언급 기록에서 견적 문의처 세 곳을 고르는 규칙과 업체 분류 기준, 측정 한계를 설명합니다.',
  path: 'method/', image: 'page/method', imageTitle: '세 곳을 고르는 방법',
};
export const missingMeta: PageMeta = {
  title: '페이지를 찾을 수 없습니다 | 견적 세 장', description: '입력한 주소의 페이지를 찾을 수 없습니다. 견적 세 장 작업 화면에서 다시 시작할 수 있습니다.',
  path: '404.html', image: 'page/missing', imageTitle: '페이지를 찾을 수 없습니다',
};

export const movePages = snapshot.conditions.map((condition) => {
  const heading = `${condition.label} 견적`;
  const description = `‘${condition.label}’ 조건으로 문의처를 골랐습니다. 세 곳에 같은 요청서를 보내고 통화 내용을 비교해 보세요.`;
  return {
    condition, heading, description,
    selection: { ...defaultSelection, conditionSlugs: [condition.slug] },
    meta: { title: `${heading} | 견적 세 장`, description, path: `move/${condition.slug}/`,
      image: `move/${condition.slug}`, imageTitle: heading } satisfies PageMeta,
  };
});

export const areaPages = snapshot.regions.map((region) => {
  const heading = `${region.name}에서 출발하는 이사 견적`;
  const description = `출발 지역은 ${region.name}입니다. 이 지역의 측정 기록을 세 번째 장에 우선 사용합니다.`;
  return {
    region, heading, description, selection: { ...defaultSelection, regionSlug: region.slug },
    meta: { title: `${heading} | 견적 세 장`, description, path: `area/${region.slug}/`,
      image: `area/${region.slug}`, imageTitle: heading } satisfies PageMeta,
  };
});

export function moverPath(id: string) {
  return `mover/${keys.get(id)}/`;
}

export const moverPages = Object.entries(snapshot.entities).map(([id, entity]) => {
  const key = keys.get(id)!;
  const conditions = snapshot.conditions.filter(({ mentions }) => mentions[id] > 0);
  const regions = snapshot.regions.filter(({ mentions }) => mentions[id] > 0);
  const footprint = [...conditions.map(({ label }) => label), ...regions.map(({ name }) => name)].slice(0, 3).join(', ');
  const detail = footprint ? `언급된 조건과 지역은 ${footprint}입니다.` : '스냅샷에 남은 업체 원본과 인용 자료를 확인하세요.';
  return { id, key, entity, conditions, regions, meta: {
    title: `${entity.displayName} 업체 기록 (${entity.slug ?? id}) | 견적 세 장`,
    description: `${entity.displayName}의 GenRank 언급 기록. ${detail} 업체 식별 경로 ${key}.`,
    path: moverPath(id), image: `mover/${key}`, imageTitle: `${entity.displayName} 업체 기록`,
  } satisfies PageMeta };
});

export const pageMetadata = [homeMeta, methodMeta, missingMeta,
  ...movePages.map(({ meta }) => meta), ...areaPages.map(({ meta }) => meta), ...moverPages.map(({ meta }) => meta)];
