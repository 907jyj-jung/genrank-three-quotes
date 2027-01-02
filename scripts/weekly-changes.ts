import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';
import { compareId, regionalCandidates } from '../src/lib/select';
import { atomicWrite, readPreviousSnapshot } from './history';

const outputFile = 'src/data/weekly-changes.json';
const scriptFile = 'scripts/weekly-changes.ts';
const command = 'npm run facts:weekly';
const defaultExpectedRegionCount = 32;

export type WeeklySnapshot = Pick<Snapshot, 'weekStart' | 'fetchedAt' | 'entities' | 'regions'>;
type Region = Snapshot['regions'][number];

export type WeeklyChangeAdded = {
  companyId: string;
  name: string;
  rank: number;
};

export type WeeklyChangeRemoved = {
  companyId: string;
  name: string;
  previousRank: number;
};

export type WeeklyChangeRankChange = {
  companyId: string;
  name: string;
  previousRank: number;
  rank: number;
  delta: number;
};

export type RegionWeeklyChanges = {
  added: WeeklyChangeAdded[];
  removed: WeeklyChangeRemoved[];
  rankChanges: WeeklyChangeRankChange[];
};

export type WeeklyChangesSummary = {
  regionsChanged: number;
  added: number;
  removed: number;
  rankChanged: number;
};

type WeeklyChangesBase = {
  schemaVersion: 1;
  computedAt: string;
  source: {
    script: typeof scriptFile;
    command: typeof command;
  };
  summary: WeeklyChangesSummary;
  regions: Record<string, RegionWeeklyChanges>;
};

export type WeeklyChanges =
  | (WeeklyChangesBase & {
      available: false;
      previousWeek: null;
      currentWeek: null;
    })
  | (WeeklyChangesBase & {
      available: true;
      previousWeek: string;
      currentWeek: string;
    });

export type RankedCandidate = {
  companyId: string;
  name: string;
  mentions: number;
  rank: number;
};

const normalizeNewlines = (text: string) => text.replaceAll('\r\n', '\n');

function resolveEntityName(entity: WeeklySnapshot['entities'][string]): string {
  return entity.displayName?.trim() || entity.name;
}

function indexRegionsBySlug(regions: WeeklySnapshot['regions'], label: string): Map<string, Region> {
  const map = new Map<string, Region>();
  for (const region of regions) {
    if (map.has(region.slug)) {
      throw new Error(`${label} 스냅샷에 중복된 지역 slug가 있습니다: ${region.slug}`);
    }
    map.set(region.slug, region);
  }
  return map;
}

/**
 * 지역별 후보를 src/lib/select.ts의 regionalCandidates 단일 소스로 추출·정렬하고 경쟁 순위를 부여합니다.
 * - 후보 기준·정렬: regionalCandidates 재사용 (Object.hasOwn + isCandidateKind + mentions >= 2, byFit 정렬)
 * - 순위 규칙: 1부터 시작하며, 언급 수(mentions)가 같은 동률 업체끼리는 같은 순위(경쟁 순위, 1, 2, 2, 4 방식)를 부여합니다.
 * - 동률 안정성: 같은 순위 내 출력 순서는 companyId 오름차순으로 고정되므로 동률 업체의 키 순서 변동만으로 rankChanges가 발생하지 않습니다.
 * - 업체 ID 매칭: snapshot.entities의 companyId 문자열 완전 일치를 기준으로 하며, ID 개명·병합 시 removed + added로 기록됩니다.
 */
export function rankRegionCandidates(
  snapshot: WeeklySnapshot,
  region: Region | undefined,
): Map<string, RankedCandidate> {
  const ranked = new Map<string, RankedCandidate>();
  if (!region) return ranked;

  const candidates = regionalCandidates(snapshot, region);
  let currentRank = 0;
  for (const [index, candidate] of candidates.entries()) {
    if (index === 0 || candidate.mentions !== candidates[index - 1].mentions) {
      currentRank = index + 1;
    }
    ranked.set(candidate.id, {
      companyId: candidate.id,
      name: resolveEntityName(candidate.entity),
      mentions: candidate.mentions,
      rank: currentRank,
    });
  }
  return ranked;
}

export function buildWeeklyChanges(current: WeeklySnapshot, previous: WeeklySnapshot | null = null): WeeklyChanges {
  const source = { script: scriptFile, command } as const;
  if (previous && previous.weekStart > current.weekStart) {
    throw new Error(
      `previousWeek(${previous.weekStart})가 currentWeek(${current.weekStart})보다 미래입니다.`,
    );
  }

  const currentBySlug = indexRegionsBySlug(current.regions, 'current');
  if (!previous || previous.weekStart === current.weekStart) {
    return {
      schemaVersion: 1,
      available: false,
      previousWeek: null,
      currentWeek: null,
      computedAt: current.fetchedAt,
      source,
      summary: { regionsChanged: 0, added: 0, removed: 0, rankChanged: 0 },
      regions: {},
    };
  }

  const previousBySlug = indexRegionsBySlug(previous.regions, 'previous');
  // 계약: regions 키는 현재 활성 페이지 라우트(current.regions)와 1:1 일치해야 함
  const slugs = [...currentBySlug.keys()].sort(compareId);

  const regions = new Map<string, RegionWeeklyChanges>();
  const summary: WeeklyChangesSummary = { regionsChanged: 0, added: 0, removed: 0, rankChanged: 0 };

  for (const slug of slugs) {
    const prevRanked = rankRegionCandidates(previous, previousBySlug.get(slug));
    const currRanked = rankRegionCandidates(current, currentBySlug.get(slug));

    const added: WeeklyChangeAdded[] = [];
    const removed: WeeklyChangeRemoved[] = [];
    const rankChanges: WeeklyChangeRankChange[] = [];

    for (const [companyId, curr] of currRanked) {
      const prev = prevRanked.get(companyId);
      if (!prev) {
        added.push({ companyId, name: curr.name, rank: curr.rank });
      } else if (prev.rank !== curr.rank) {
        rankChanges.push({
          companyId,
          name: curr.name,
          previousRank: prev.rank,
          rank: curr.rank,
          delta: prev.rank - curr.rank,
        });
      }
    }

    for (const [companyId, prev] of prevRanked) {
      if (!currRanked.has(companyId)) {
        const currEntity = Object.hasOwn(current.entities, companyId) ? current.entities[companyId] : undefined;
        const name = currEntity ? resolveEntityName(currEntity) : prev.name;
        removed.push({ companyId, name, previousRank: prev.rank });
      }
    }

    added.sort((a, b) => a.rank - b.rank || compareId(a.companyId, b.companyId));
    removed.sort((a, b) => a.previousRank - b.previousRank || compareId(a.companyId, b.companyId));
    rankChanges.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || compareId(a.companyId, b.companyId));

    regions.set(slug, { added, removed, rankChanges });
    if (added.length > 0 || removed.length > 0 || rankChanges.length > 0) {
      summary.regionsChanged++;
      summary.added += added.length;
      summary.removed += removed.length;
      summary.rankChanged += rankChanges.length;
    }
  }

  return {
    schemaVersion: 1,
    available: true,
    previousWeek: previous.weekStart,
    currentWeek: current.weekStart,
    computedAt: current.fetchedAt,
    source,
    summary,
    regions: Object.fromEntries(regions),
  };
}

export async function syncWeeklyChanges({
  dataDir = fileURLToPath(new URL('../data/', import.meta.url)),
  sourcePath = join(dataDir, 'snapshot.json'),
  historyDir = join(dataDir, 'history'),
  outputPath = fileURLToPath(new URL(`../${outputFile}`, import.meta.url)),
  check = false,
  expectedRegionCount = defaultExpectedRegionCount,
}: {
  dataDir?: string;
  sourcePath?: string;
  historyDir?: string;
  outputPath?: string;
  check?: boolean;
  expectedRegionCount?: number;
} = {}): Promise<WeeklyChanges> {
  const current = snapshotSchema.parse(JSON.parse(await readFile(sourcePath, 'utf8')));
  if (current.regions.length !== expectedRegionCount) {
    throw new Error(
      `current 스냅샷의 지역 수가 ${current.regions.length}개입니다(기대값: ${expectedRegionCount}개).`,
    );
  }
  const previous = await readPreviousSnapshot(historyDir, current.weekStart);
  const changes = buildWeeklyChanges(current, previous);
  const expected = JSON.stringify(changes, null, 2) + '\n';
  if (check) {
    let actual: string;
    try {
      actual = await readFile(outputPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(`${outputFile} 파일이 없습니다. npm run facts:weekly로 생성하세요.`);
      }
      throw error;
    }
    if (normalizeNewlines(actual) !== expected) {
      throw new Error(`${outputFile}의 내용이 계산 결과와 다릅니다. npm run facts:weekly로 갱신하세요.`);
    }
    return changes;
  }
  await atomicWrite(outputPath, expected);
  return changes;
}

function parseCliArgs(argv: readonly string[]) {
  let check = false;
  let dataDir: string | undefined;
  let outputPath: string | undefined;
  let expectedRegionCount: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = resolve(argv[++i]);
    } else if (arg === '--output' && argv[i + 1]) {
      outputPath = resolve(argv[++i]);
    } else if (arg === '--expected-regions' && argv[i + 1]) {
      const raw = argv[++i];
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`유효하지 않은 --expected-regions 값입니다: ${raw}`);
      }
      expectedRegionCount = parsed;
    }
  }

  return { check, dataDir, outputPath, expectedRegionCount };
}

async function main(argv: readonly string[]) {
  const { check, dataDir, outputPath, expectedRegionCount } = parseCliArgs(argv);
  await syncWeeklyChanges({ check, dataDir, outputPath, expectedRegionCount });
  console.log(check ? `${outputFile}의 내용이 계산 결과와 일치합니다.` : `${outputFile}을 생성했습니다.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
