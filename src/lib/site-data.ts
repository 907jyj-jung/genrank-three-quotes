import rawSnapshot from '../../data/snapshot.json';
import { computeConditionComposition, computeRegionalEcho } from './insights';
import { moverKeys } from './routes';
import { snapshotSchema } from './schema';
import type { CompositionStat } from './v2-contract';
import { builtWeeklyDiff } from './weekly-data';
import type { Selection } from './workspace';

export const snapshot = snapshotSchema.parse(rawSnapshot);
export const weeklyDiff = builtWeeklyDiff(snapshot.weekStart);
export const keys = moverKeys(snapshot.entities);
export const defaultSelection: Selection = { conditionSlugs: ['logistics-moving-transactional-small-moving'], regionSlug: null, excludePlatforms: false };
export type PageMeta = { title: string; description: string; path: string; image: string; imageTitle: string; imageFact?: string };

export const homeHeading = '이사 견적, 세 곳에 같은 조건으로 물어보세요.';
export const homeMeta: PageMeta = {
  title: '이사 견적 세 장, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장',
  description: '포장이사, 반포장이사, 원룸 이사 조건을 고르면 견적을 물어볼 곳 세 곳을 고릅니다. 같은 요청서를 보내고 통화하며 들은 금액을 적어 한 곳을 정하세요.',
  path: '', image: 'page/home', imageTitle: homeHeading,
};
export const methodMeta: PageMeta = {
  title: '세 곳을 고르는 방법 | 이사 견적 세 장', description: '언급 기록에서 견적 문의처 세 곳을 고르는 규칙과 업체 분류 기준, 측정 한계를 설명합니다.',
  path: 'method/', image: 'page/method', imageTitle: '세 곳을 고르는 방법',
};
export const missingMeta: PageMeta = {
  title: '페이지를 찾을 수 없습니다 | 이사 견적 세 장', description: '입력한 주소의 페이지를 찾을 수 없습니다. 이사 견적 세 장 작업 화면에서 다시 시작할 수 있습니다.',
  path: '404.html', image: 'page/missing', imageTitle: '페이지를 찾을 수 없습니다',
};

function compositionFact(scope: string, { totalMentions, platformPct }: CompositionStat) {
  const share = platformPct === null ? '집계 없음' : `${platformPct.toFixed(1)}%`;
  return `${scope} 언급 ${totalMentions}건, 중개 앱 비중 ${share}`;
}

export const movePages = snapshot.conditions.map((condition) => {
  const heading = `${condition.label} 견적`;
  const description = `‘${condition.label}’ 조건으로 문의처를 골랐습니다. 세 곳에 같은 요청서를 보내고 통화 내용을 비교해 보세요.`;
  const imageFact = compositionFact('이 조건 AI 답변', computeConditionComposition(snapshot, [condition.slug]));
  return {
    condition, heading, description,
    selection: { ...defaultSelection, conditionSlugs: [condition.slug] },
    meta: { title: `${condition.label} 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장`,
      description: `${condition.label} 견적을 물어볼 곳 세 곳을 최근 4주 AI 답변 기록에서 고릅니다. 같은 요청서를 보내고 통화 내용을 적어 두세요. 출처: GenRank.com`,
      path: `move/${condition.slug}/`,
      // The bundled Do Hyeon font has no middle-dot glyph.
      image: `move/${condition.slug}`, imageTitle: heading.replaceAll('·', '/'), imageFact } satisfies PageMeta,
  };
});

export const areaPages = snapshot.regions.map((region) => {
  const heading = `${region.name}에서 출발하는 이사 견적`;
  const description = `출발 지역은 ${region.name}입니다. 이 지역의 측정 기록을 세 번째 장에 우선 사용합니다.`;
  const imageFact = compositionFact('이 지역 질문', computeRegionalEcho(snapshot, region.slug)!);
  return {
    region, heading, description, selection: { ...defaultSelection, regionSlug: region.slug },
    meta: { title: `${region.name} 이사 견적, 세 곳에 같은 조건으로 물어보기 | 이사 견적 세 장`,
      description: `${region.name}에서 출발하는 이사 견적을 물어볼 곳 세 곳을 고릅니다. 셋째 장은 ${region.name} 기록을 먼저 봅니다. 출처: GenRank.com`,
      path: `area/${region.slug}/`,
      image: `area/${region.slug}`, imageTitle: heading, imageFact } satisfies PageMeta,
  };
});

export function moverPath(id: string) {
  return `mover/${keys.get(id)}/`;
}

const moverLabels = (() => {
  const base = Object.entries(snapshot.entities).map(([id, entity]) => {
    const regions = snapshot.regions.filter(({ mentions }) => mentions[id] > 0);
    // Entities without regional mentions were recorded only for national questions.
    const region = regions.length ? regions.map(({ name }) => name).join(', ') : '전국';
    return { id, name: entity.displayName, region };
  });
  const counts = new Map<string, number>();
  for (const { name, region } of base) {
    const label = name + ' (' + region + ')';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return new Map(base.map(({ id, name, region }) => {
    const label = name + ' (' + region + ')';
    return [id, (counts.get(label) ?? 0) > 1 ? name + ' (' + region + ', ' + keys.get(id)! + ')' : label] as const;
  }));
})();

export const moverPages = Object.entries(snapshot.entities).map(([id, entity]) => {
  const key = keys.get(id)!;
  const conditions = snapshot.conditions.filter(({ mentions }) => mentions[id] > 0);
  const regions = snapshot.regions.filter(({ mentions }) => mentions[id] > 0);
  const label = moverLabels.get(id)!;
  return { id, key, entity, conditions, regions, meta: {
    title: `${label} 이사 견적 문의 전에 볼 기록 | 이사 견적 세 장`,
    description: `${label}가 어떤 이사 조건과 지역 질문의 AI 답변에 나왔는지 최근 4주 기록으로 봅니다. 이 업체를 넣어 견적 요청서를 쓸 수 있습니다.`,
    path: moverPath(id), image: `mover/${key}`, imageTitle: `${label} 업체 기록`,
    imageFact: `전국 이사 조건 ${conditions.length}개와 지역 질문 ${regions.length}개의 AI 답변에서 언급`,
  } satisfies PageMeta };
});

export function searchKeywords(region?: string): string[] {
  const regional = region
    ? [region + ' 이사 견적']
    : [...new Set(['부산', '수원', ...snapshot.regions.map(({ name }) => name)])].map((name) => name + ' 이사 견적');
  return [
    '이사 견적', '포장이사 견적', '반포장이사 견적', '원룸 이사 견적',
    '이사업체 고르기', '이삿짐센터 견적 문의', '이사 견적 요청서',
    ...regional,
    '보관이사', '장거리 이사 견적',
  ];
}

export const pageMetadata = [homeMeta, methodMeta, missingMeta,
  ...movePages.map(({ meta }) => meta), ...areaPages.map(({ meta }) => meta), ...moverPages.map(({ meta }) => meta)];
