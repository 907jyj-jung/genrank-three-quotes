import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';
import { atomicWrite } from './history';

const sourceFile = 'data/snapshot.json';
const outputFile = 'src/data/new-facts.json';
const scriptFile = 'scripts/new-facts.ts';
const command = 'npm run facts:new';

type FactSnapshot = Pick<Snapshot, 'weekStart' | 'fetchedAt' | 'window' | 'entities' | 'regions' | 'conditions'>;
type Mentions = Snapshot['conditions'][number]['mentions'];

function mentionsByFamily(entities: Snapshot['entities'], mentions: Mentions, kind: 'mover' | 'platform') {
  const totals = new Map<string, number>();
  for (const [id, count] of Object.entries(mentions)) {
    const entity = entities[id];
    if (count <= 0 || entity?.kind !== kind) continue;
    totals.set(entity.family, (totals.get(entity.family) ?? 0) + count);
  }
  return totals;
}

function sharesFamily(first: ReadonlyMap<string, number>, second: ReadonlyMap<string, number>) {
  for (const family of first.keys()) if (second.has(family)) return true;
  return false;
}

function countRegionalPairs({ regions, entities }: FactSnapshot) {
  const measured = regions.map(({ mentions }) => ({
    movers: mentionsByFamily(entities, mentions, 'mover'),
    platforms: mentionsByFamily(entities, mentions, 'platform'),
  })).filter(({ movers }) => movers.size > 0);

  let regionPairCount = 0;
  let noSharedMoverPairCount = 0;
  let sharedPlatformAmongNoSharedMoverPairCount = 0;
  for (const [index, first] of measured.entries()) {
    for (const second of measured.slice(index + 1)) {
      regionPairCount++;
      if (sharesFamily(first.movers, second.movers)) continue;
      noSharedMoverPairCount++;
      if (sharesFamily(first.platforms, second.platforms)) sharedPlatformAmongNoSharedMoverPairCount++;
    }
  }
  return { regionCountWithMovers: measured.length, regionPairCount, noSharedMoverPairCount, sharedPlatformAmongNoSharedMoverPairCount };
}

function countNationalCoverage({ conditions, entities }: FactSnapshot) {
  let totalMoverMentions = 0;
  const coverage = new Map<string, { conditionCount: number; mentions: number }>();
  for (const { mentions } of conditions) {
    for (const [family, count] of mentionsByFamily(entities, mentions, 'mover')) {
      const previous = coverage.get(family);
      coverage.set(family, {
        conditionCount: (previous?.conditionCount ?? 0) + 1,
        mentions: (previous?.mentions ?? 0) + count,
      });
      totalMoverMentions += count;
    }
  }
  const allConditions = [...coverage.values()].filter(({ conditionCount }) => conditionCount === conditions.length);
  return {
    conditionCount: conditions.length,
    moverFamilyCount: coverage.size,
    moverFamilyInEveryConditionCount: allConditions.length,
    mentionsOfMoversInEveryCondition: allConditions.reduce((sum, { mentions }) => sum + mentions, 0),
    totalMoverMentions,
  };
}

const percent = (numerator: number, denominator: number) => Math.round(numerator * 1000 / denominator) / 10;

export function buildNewFacts(snapshot: FactSnapshot) {
  const period = `${snapshot.window.from}~${snapshot.window.to}`;
  const pairs = countRegionalPairs(snapshot);
  const coverage = countNationalCoverage(snapshot);
  const regionalFact = pairs.regionPairCount > 0 ? {
    id: 'regional-mover-gaps',
    sentence: `AI 지역 질문 ${pairs.regionPairCount}쌍 중 ${pairs.noSharedMoverPairCount}쌍은 공통 이사업체 0곳`,
    detail: `이사업체가 나온 ${pairs.regionCountWithMovers}개 지역의 질문을 두 곳씩 비교했습니다. 이사업체 브랜드가 하나도 겹치지 않은 ${pairs.noSharedMoverPairCount}쌍 중 ${pairs.sharedPlatformAmongNoSharedMoverPairCount}쌍에서는 같은 중개 앱 브랜드가 나왔습니다.`,
    values: {
      ...pairs,
      noSharedMoverPairPct: percent(pairs.noSharedMoverPairCount, pairs.regionPairCount),
    },
    sources: [{ file: sourceFile, fields: 'weekStart, window, regions[].mentions, entities[id].kind, entities[id].family' }],
    method: '양쪽에 이사업체 언급이 있는 지역 쌍마다 양수 언급의 브랜드 집합을 업종별로 비교했습니다. 비율은 소수점 둘째 자리에서 반올림했습니다.',
    limitations: `${period} AI 답변 집계에서 지역별 2회 이상 언급된 상위 8개 후보까지만 비교했습니다. 같은 브랜드의 지점은 묶었으며, 실제 영업 지역이나 견적 가능 여부는 알 수 없습니다.`,
  } : null;

  const nationalFact = coverage.totalMoverMentions > 0 ? {
    id: 'movers-across-conditions',
    sentence: `AI가 전국 이사 질문 ${coverage.conditionCount}개에서 모두 언급한 이사업체 ${coverage.moverFamilyInEveryConditionCount}곳`,
    detail: `전국 질문에 나온 이사업체 브랜드 ${coverage.moverFamilyCount}곳 중 ${coverage.moverFamilyInEveryConditionCount}곳이 모든 조건에 등장했습니다. 이 브랜드들의 언급은 전국 질문 ${coverage.conditionCount}개의 이사업체 언급 ${coverage.totalMoverMentions}건 중 ${coverage.mentionsOfMoversInEveryCondition}건(${percent(coverage.mentionsOfMoversInEveryCondition, coverage.totalMoverMentions).toFixed(1)}%)입니다.`,
    values: {
      ...coverage,
      mentionsOfMoversInEveryConditionPct: percent(coverage.mentionsOfMoversInEveryCondition, coverage.totalMoverMentions),
    },
    sources: [{ file: sourceFile, fields: 'weekStart, window, conditions[].mentions, entities[id].kind, entities[id].family' }],
    method: '조건별 양수 이사업체 언급을 브랜드로 묶고 모든 조건에 있는 브랜드의 언급 건수를 합했습니다. 비율은 소수점 둘째 자리에서 반올림했습니다.',
    limitations: `${period} AI 답변 집계에서 조건별 언급 상위 20개 후보까지만 사용했습니다. 같은 브랜드의 지점과 서비스는 묶었으며, 언급 빈도로 가격이나 품질을 판단할 수 없습니다.`,
  } : null;

  const facts = [regionalFact, nationalFact].filter((fact) => fact !== null);
  // 화면 대표 문장은 가장 앞선 사실(지역 쌍 비교)이며, 없으면 전국 조건 사실을 씁니다. 둘 다 없으면 빈 값으로 두어 화면이 줄을 숨깁니다.
  const headline = regionalFact
    ? { text: regionalFact.sentence, note: '저장된 지역별 상위 8개 후보 기준', value: pairs.noSharedMoverPairCount, unit: '쌍' }
    : nationalFact
      ? { text: nationalFact.sentence, note: '저장된 조건별 상위 20개 후보 기준', value: coverage.moverFamilyInEveryConditionCount, unit: '곳' }
      : { text: '', note: '', value: 0, unit: '' };

  return {
    schemaVersion: 1,
    weekStart: snapshot.weekStart,
    headline: headline.text,
    headlineNote: headline.note,
    value: headline.value,
    unit: headline.unit,
    source: { file: sourceFile, script: scriptFile, command },
    computedAt: snapshot.fetchedAt,
    generatedFrom: [sourceFile],
    facts,
  };
}

export async function syncNewFacts({
  sourcePath = fileURLToPath(new URL(`../${sourceFile}`, import.meta.url)),
  outputPath = fileURLToPath(new URL(`../${outputFile}`, import.meta.url)),
  check = false,
}: {
  sourcePath?: string;
  outputPath?: string;
  check?: boolean;
} = {}) {
  const snapshot = snapshotSchema.parse(JSON.parse(await readFile(sourcePath, 'utf8')));
  const facts = buildNewFacts(snapshot);
  const expected = JSON.stringify(facts, null, 2) + '\n';
  if (check) {
    const actual = await readFile(outputPath, 'utf8');
    if (actual !== expected) throw new Error(`${outputFile}의 내용이 계산 결과와 다릅니다. npm run facts:new로 갱신하세요.`);
    return facts;
  }
  await atomicWrite(outputPath, expected);
  return facts;
}

async function main(check: boolean) {
  await syncNewFacts({ check });
  console.log(check ? `${outputFile}의 내용이 계산 결과와 일치합니다.` : `${outputFile}을 생성했습니다.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main(process.argv.includes('--check'));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
