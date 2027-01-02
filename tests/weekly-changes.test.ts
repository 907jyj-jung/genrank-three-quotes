import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import schemaTemplateRaw from '../data/snapshot.json';
import { commitRefreshAndPush } from '../scripts/git-usage';
import { buildWeeklyChanges, rankRegionCandidates, syncWeeklyChanges } from '../scripts/weekly-changes';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';
import { regionalCandidates, replacementCandidates } from '../src/lib/select';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
// 스키마의 부가 메타필드 호환성만 차용하며, 테스트에 사용되는 주차·시각·업체·지역·언급 수는 모두 고정 픽스처로 덮어씁니다.
const schemaTemplate = snapshotSchema.parse(schemaTemplateRaw);
const [regionTemplate] = schemaTemplate.regions;
const entityTemplate = Object.values(schemaTemplate.entities)[0];
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeEntity(
  name: string,
  displayName: string,
  kind: Snapshot['entities'][string]['kind'] = 'mover',
  family = name,
): Snapshot['entities'][string] {
  return { ...entityTemplate, name, displayName, kind, family };
}

function makeRegion(slug: string, mentions: Record<string, number>, trials = 24): Snapshot['regions'][number] {
  return {
    ...regionTemplate,
    slug,
    name: `${slug}-지역`,
    questionSlug: `q-${slug}`,
    question: `${slug} 지역 추천 이사 업체`,
    trials,
    mentions,
  };
}

function makeSnapshot(overrides: {
  weekStart: string;
  fetchedAt: string;
  entities: Snapshot['entities'];
  regions: Snapshot['regions'];
}): Snapshot {
  return snapshotSchema.parse({
    ...schemaTemplate,
    ...overrides,
  });
}

function makeBaseEntities(): Snapshot['entities'] {
  return {
    'co-a': makeEntity('에이이사', 'A이사', 'mover', 'fam-a'),
    'co-b': makeEntity('비이사', 'B이사', 'mover', 'fam-b'),
    'co-c': makeEntity('씨플랫폼', 'C플랫폼', 'platform', 'fam-c'),
    'co-d': makeEntity('디이사', 'D이사', 'mover', 'fam-d'),
    'co-e': makeEntity('이이사', 'E이사', 'mover', 'fam-e'),
    'co-f': makeEntity('에프이사', 'F이사', 'mover', 'fam-a'),
    'co-g': makeEntity('지이사', 'G이사', 'mover', 'fam-g'),
    'co-h': makeEntity('에이치이사', 'H이사', 'mover', 'fam-h'),
    'co-excluded': makeEntity('제외업체', '제외업체', 'exclude', 'fam-excluded'),
    'co-unreviewed': makeEntity('미검토업체', '미검토업체', 'unreviewed', 'fam-unreviewed'),
  };
}

function make32Regions(
  buildMentions: (index: number, slug: string) => Record<string, number> = () => ({ 'co-a': 10, 'co-b': 6 }),
  buildTrials: (index: number) => number = () => 24,
): Snapshot['regions'] {
  return Array.from({ length: 32 }, (_, idx) => {
    const slug = `region-${String(idx + 1).padStart(2, '0')}`;
    return makeRegion(slug, buildMentions(idx, slug), buildTrials(idx));
  });
}

function setupGitRepo(options: { seedWeeklyChanges: boolean; baseSnapshot: Snapshot }) {
  const root = createTempDir('genrank-weekly-git-');
  const remote = join(root, 'remote.git');
  const work = join(root, 'work');
  const emptyConfig = join(root, 'empty.gitconfig');
  writeFileSync(emptyConfig, '', 'utf8');
  const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: emptyConfig };
  const git = (args: string[], cwd: string) => {
    const res = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  };

  git(['init', '--bare', '-b', 'main', remote], root);
  git(['clone', '-q', remote, work], root);
  mkdirSync(join(work, 'data', 'history'), { recursive: true });
  mkdirSync(join(work, 'src', 'data'), { recursive: true });
  writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(options.baseSnapshot, null, 2) + '\n', 'utf8');
  writeFileSync(join(work, 'data', 'usage.json'), '{\n  "weeks": {}\n}\n', 'utf8');
  const seededFiles = ['data/snapshot.json', 'data/usage.json'];
  if (options.seedWeeklyChanges) {
    const baseChanges = buildWeeklyChanges(options.baseSnapshot, null);
    writeFileSync(
      join(work, 'src', 'data', 'weekly-changes.json'),
      JSON.stringify(baseChanges, null, 2) + '\n',
      'utf8',
    );
    seededFiles.push('src/data/weekly-changes.json');
  }
  git(['add', ...seededFiles], work);
  git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'seed'], work);
  git(['push', '-q', 'origin', 'HEAD:main'], work);

  return { root, remote, work, git };
}

describe('weekly changes', () => {
  it('computes added, removed, and rankChanges with competition ranking, tie stability, sorting, and current-only slugs', async () => {
    const dir = createTempDir('genrank-weekly-changes-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });

    const entities = makeBaseEntities();

    const previous = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [
        makeRegion('region-main', {
          'co-a': 10,
          'co-b': 8,
          'co-c': 6,
          'co-d': 4,
          'co-e': 2,
          'co-excluded': 20,
          'co-unreviewed': 15,
          'missing-entity': 10,
        }),
        makeRegion('region-tie', {
          'co-a': 10,
          'co-c': 5,
          'co-b': 5,
          'co-d': 3,
        }),
        makeRegion('region-same', {
          'co-a': 6,
          'co-b': 4,
        }),
        makeRegion('region-only-prev', {
          'co-c': 7,
          'co-b': 7,
          'co-d': 3,
          'co-e': 1,
        }),
      ],
    });

    const current = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [
        makeRegion('region-main', {
          'co-d': 12,
          'co-g': 9,
          'co-f': 9,
          'co-a': 7,
          'co-c': 5,
          'co-h': 4,
          'co-b': 3,
          'co-e': 1,
          'co-excluded': 18,
          'co-unreviewed': 12,
        }),
        makeRegion('region-tie', {
          'co-a': 10,
          'co-b': 5,
          'co-c': 5,
          'co-d': 3,
        }),
        makeRegion('region-same', {
          'co-b': 4,
          'co-a': 6,
        }),
        makeRegion('region-only-curr', {
          'co-h': 5,
          'co-f': 5,
          'co-a': 9,
          'co-g': 1,
        }),
      ],
    });

    writeFileSync(join(historyDir, '2026-12-27.json'), JSON.stringify(previous, null, 2) + '\n', 'utf8');
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(current, null, 2) + '\n', 'utf8');

    const paths = { dataDir, outputPath, expectedRegionCount: 4 };
    await expect(syncWeeklyChanges({ ...paths, check: true })).rejects.toThrow(/없습니다/);

    const result = await syncWeeklyChanges(paths);
    await expect(syncWeeklyChanges({ ...paths, check: true })).resolves.toEqual(result);

    expect(result.schemaVersion).toBe(1);
    expect(result.available).toBe(true);
    expect(result.previousWeek).toBe('2026-12-27');
    expect(result.currentWeek).toBe('2027-01-03');
    expect(result.computedAt).toBe('2027-01-05T01:17:00.000Z');
    expect(result.source).toEqual({
      script: 'scripts/weekly-changes.ts',
      command: 'npm run facts:weekly',
    });

    // 현재 주 활성 라우트(current.regions)만 오름차순으로 포함하며 이전 주에만 있던 폐지 slug는 제외된다.
    expect(Object.keys(result.regions)).toEqual([
      'region-main',
      'region-only-curr',
      'region-same',
      'region-tie',
    ]);
    expect(result.regions['region-only-prev']).toBeUndefined();

    expect(result.regions['region-main']).toEqual({
      added: [
        { companyId: 'co-f', name: 'F이사', rank: 2 },
        { companyId: 'co-g', name: 'G이사', rank: 2 },
        { companyId: 'co-h', name: 'H이사', rank: 6 },
      ],
      removed: [{ companyId: 'co-e', name: 'E이사', previousRank: 5 }],
      rankChanges: [
        { companyId: 'co-b', name: 'B이사', previousRank: 2, rank: 7, delta: -5 },
        { companyId: 'co-a', name: 'A이사', previousRank: 1, rank: 4, delta: -3 },
        { companyId: 'co-d', name: 'D이사', previousRank: 4, rank: 1, delta: 3 },
        { companyId: 'co-c', name: 'C플랫폼', previousRank: 3, rank: 5, delta: -2 },
      ],
    });

    expect(result.regions['region-tie']).toEqual({
      added: [],
      removed: [],
      rankChanges: [],
    });

    expect(result.regions['region-same']).toEqual({
      added: [],
      removed: [],
      rankChanges: [],
    });

    expect(result.regions['region-only-curr']).toEqual({
      added: [
        { companyId: 'co-a', name: 'A이사', rank: 1 },
        { companyId: 'co-f', name: 'F이사', rank: 2 },
        { companyId: 'co-h', name: 'H이사', rank: 2 },
      ],
      removed: [],
      rankChanges: [],
    });

    expect(result.summary).toEqual({
      regionsChanged: 2,
      added: 6,
      removed: 1,
      rankChanged: 4,
    });

    writeFileSync(
      outputPath,
      JSON.stringify({ ...result, summary: { ...result.summary, added: 999 } }, null, 2) + '\n',
      'utf8',
    );
    await expect(syncWeeklyChanges({ ...paths, check: true })).rejects.toThrow(/다릅니다/);
  });

  it('guards against single-week, same-week, and reversed-week inputs', async () => {
    const entities = makeBaseEntities();
    const week1 = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 5 })],
    });
    const week2 = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 8 })],
    });

    const expectedUnavailable = {
      schemaVersion: 1,
      available: false,
      previousWeek: null,
      currentWeek: null,
      computedAt: '2026-12-30T21:45:21.816Z',
      source: { script: 'scripts/weekly-changes.ts', command: 'npm run facts:weekly' },
      summary: { regionsChanged: 0, added: 0, removed: 0, rankChanged: 0 },
      regions: {},
    };

    expect(buildWeeklyChanges(week1, null)).toEqual(expectedUnavailable);
    expect(buildWeeklyChanges(week1, structuredClone(week1))).toEqual(expectedUnavailable);
    expect(() => buildWeeklyChanges(week1, week2)).toThrow(/미래입니다/);

    // history에 현재 주차 파일만 존재하고 이전 주가 없으면 available: false
    const dir = createTempDir('genrank-weekly-same-history-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(week1, null, 2) + '\n', 'utf8');
    writeFileSync(join(historyDir, '2026-12-27.json'), JSON.stringify(week1, null, 2) + '\n', 'utf8');

    const synced = await syncWeeklyChanges({ dataDir, outputPath, expectedRegionCount: 1 });
    expect(synced).toEqual(expectedUnavailable);
  });

  it('selects the immediate previous week when 3+ history files and future files exist', async () => {
    const dir = createTempDir('genrank-weekly-multi-history-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });

    const entities = makeBaseEntities();
    const w1 = makeSnapshot({
      weekStart: '2026-12-13',
      fetchedAt: '2026-12-16T00:00:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10 })],
    });
    const w2 = makeSnapshot({
      weekStart: '2026-12-20',
      fetchedAt: '2026-12-23T00:00:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 6 })],
    });
    const w3 = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 6, 'co-c': 4 })],
    });
    const current = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 6, 'co-c': 4, 'co-d': 3 })],
    });
    const future = makeSnapshot({
      weekStart: '2027-01-10',
      fetchedAt: '2027-01-12T00:00:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-h': 20 })],
    });

    writeFileSync(join(historyDir, '2026-12-13.json'), JSON.stringify(w1, null, 2) + '\n', 'utf8');
    writeFileSync(join(historyDir, '2026-12-20.json'), JSON.stringify(w2, null, 2) + '\n', 'utf8');
    writeFileSync(join(historyDir, '2026-12-27.json'), JSON.stringify(w3, null, 2) + '\n', 'utf8');
    writeFileSync(join(historyDir, '2027-01-10.json'), JSON.stringify(future, null, 2) + '\n', 'utf8');
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(current, null, 2) + '\n', 'utf8');

    const result = await syncWeeklyChanges({ dataDir, outputPath, expectedRegionCount: 1 });
    expect(result.available).toBe(true);
    expect(result.previousWeek).toBe('2026-12-27');
    expect(result.currentWeek).toBe('2027-01-03');
    expect(result.regions.seoul).toEqual({
      added: [{ companyId: 'co-d', name: 'D이사', rank: 4 }],
      removed: [],
      rankChanges: [],
    });
  });

  it('matches src/lib/select.ts regionalCandidates across all 32 fixed fixture regions', () => {
    const entities = makeBaseEntities();
    const regions = make32Regions(
      (idx) => ({
        'co-a': 10 + (idx % 3),
        'co-b': 6,
        'co-c': idx % 2 === 0 ? 6 : 4,
        'co-f': 6, // co-a와 동일 family이지만 regional 후보 목록에는 포함됨
        'co-g': idx % 5 === 0 ? 1 : 3, // mentions < 2 경계 포함
        'co-excluded': 15,
        'co-unreviewed': 12,
        'unknown-id': 9,
      }),
      (idx) => 12 + (idx % 4) * 6,
    );

    const fixture = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions,
    });

    for (const region of fixture.regions) {
      const fromSelect = regionalCandidates(fixture, region);
      const fromWeekly = rankRegionCandidates(fixture, region);

      expect([...fromWeekly.keys()]).toEqual(fromSelect.map((card) => card.id));
      let expectedRank = 0;
      fromSelect.forEach((card, index) => {
        if (index === 0 || card.mentions !== fromSelect[index - 1].mentions) {
          expectedRank = index + 1;
        }
        const entry = fromWeekly.get(card.id);
        expect(entry).toBeDefined();
        expect(entry?.companyId).toBe(card.id);
        expect(entry?.mentions).toBe(card.mentions);
        expect(entry?.rank).toBe(expectedRank);
      });
    }
  });

  it('matches the regional selection candidates for all current routes', () => {
    expect(schemaTemplate.regions).toHaveLength(32);
    const conditionSlugs = [schemaTemplate.conditions[0].slug];
    for (const region of schemaTemplate.regions) {
      const cards = replacementCandidates(
        schemaTemplate, { conditionSlugs, regionSlug: region.slug }, [null, null, null], 2,
      ).filter(({ source }) => source === 'regional');
      const ranked = [...rankRegionCandidates(schemaTemplate, region).values()];
      expect(ranked.map(({ companyId, rank }) => [companyId, rank])).toEqual(
        cards.map(({ id, mentions }) => [id, 1 + cards.filter((card) => card.mentions > mentions).length]),
      );
    }
  });

  it('matches the repository artifact and the current route set for any available week', async () => {
    const result = await syncWeeklyChanges({ check: true });
    expect(result.computedAt).toBe(schemaTemplate.fetchedAt);
    if (result.available) {
      expect(result.currentWeek).toBe(schemaTemplate.weekStart);
      expect(result.previousWeek < result.currentWeek).toBe(true);
      expect(Object.keys(result.regions).sort()).toEqual(schemaTemplate.regions.map(({ slug }) => slug).sort());
    } else {
      expect(result.previousWeek).toBeNull();
      expect(result.currentWeek).toBeNull();
      expect(result.summary).toEqual({ regionsChanged: 0, added: 0, removed: 0, rankChanged: 0 });
      expect(result.regions).toEqual({});
    }
  });

  it('includes all 32 regions with empty arrays for unchanged regions and enforces expectedRegionCount', async () => {
    const dir = createTempDir('genrank-weekly-32-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });

    const entities = makeBaseEntities();
    const previous = makeSnapshot({
      weekStart: '2026-12-20',
      fetchedAt: '2026-12-23T12:00:00.000Z',
      entities,
      regions: make32Regions(),
    });
    const currentRegions = make32Regions();
    currentRegions[0].mentions['co-c'] = 3;
    const current = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: currentRegions,
    });

    writeFileSync(join(historyDir, '2026-12-20.json'), JSON.stringify(previous, null, 2) + '\n', 'utf8');
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(current, null, 2) + '\n', 'utf8');

    const result = await syncWeeklyChanges({ dataDir, outputPath });
    expect(result.available).toBe(true);
    const regionSlugs = Object.keys(result.regions);
    expect(regionSlugs).toHaveLength(32);
    expect(result.summary).toEqual({
      regionsChanged: 1,
      added: 1,
      removed: 0,
      rankChanged: 0,
    });
    expect(result.regions['region-01']).toEqual({
      added: [{ companyId: 'co-c', name: 'C플랫폼', rank: 3 }],
      removed: [],
      rankChanges: [],
    });
    for (const slug of regionSlugs.slice(1)) {
      expect(result.regions[slug]).toEqual({ added: [], removed: [], rankChanges: [] });
    }

    // 31개 지역만 존재하는 손상 스냅샷은 expectedRegionCount=32 검증에서 실패한다.
    const brokenCurrent = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: current.regions.slice(0, 31),
    });
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(brokenCurrent, null, 2) + '\n', 'utf8');
    await expect(
      syncWeeklyChanges({ dataDir, outputPath }),
    ).rejects.toThrow(/31개.*32개/);
  });

  it('includes regions with zero qualifying candidates as empty arrays without incrementing regionsChanged', () => {
    const entities = makeBaseEntities();
    const previous = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [
        makeRegion('region-empty', {}),
        makeRegion('region-below-threshold', { 'co-a': 1, 'co-b': 1, 'co-excluded': 10 }),
      ],
    });
    const current = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [
        makeRegion('region-empty', {}),
        makeRegion('region-below-threshold', { 'co-a': 1, 'co-unreviewed': 8 }),
      ],
    });

    const result = buildWeeklyChanges(current, previous);
    expect(result.available).toBe(true);
    expect(result.regions).toEqual({
      'region-below-threshold': { added: [], removed: [], rankChanges: [] },
      'region-empty': { added: [], removed: [], rankChanges: [] },
    });
    expect(result.summary).toEqual({
      regionsChanged: 0,
      added: 0,
      removed: 0,
      rankChanged: 0,
    });
  });

  it('throws on duplicate region slugs in current or previous snapshots', () => {
    const entities = makeBaseEntities();
    const valid = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 5 })],
    });
    const dupCurrent = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 5 }), makeRegion('seoul', { 'co-b': 6 })],
    });
    const dupPrevious = makeSnapshot({
      weekStart: '2026-12-20',
      fetchedAt: '2026-12-23T00:00:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 5 }), makeRegion('seoul', { 'co-b': 6 })],
    });

    expect(() => buildWeeklyChanges(dupCurrent, valid)).toThrow(/중복된 지역 slug/);
    expect(() => buildWeeklyChanges(dupCurrent, null)).toThrow(/중복된 지역 slug/);
    expect(() => buildWeeklyChanges(valid, dupPrevious)).toThrow(/중복된 지역 slug/);
  });

  it('produces byte-identical output regardless of regions, entities, and mentions key permutation', () => {
    const entitiesA: Snapshot['entities'] = {
      'co-a': makeEntity('에이', 'A이사', 'mover', 'a'),
      'co-b': makeEntity('비', 'B이사', 'mover', 'b'),
      'co-c': makeEntity('씨', 'C플랫폼', 'platform', 'c'),
      'co-d': makeEntity('디', 'D이사', 'mover', 'd'),
    };
    const entitiesB: Snapshot['entities'] = {
      'co-d': makeEntity('디', 'D이사', 'mover', 'd'),
      'co-c': makeEntity('씨', 'C플랫폼', 'platform', 'c'),
      'co-b': makeEntity('비', 'B이사', 'mover', 'b'),
      'co-a': makeEntity('에이', 'A이사', 'mover', 'a'),
    };

    const prevA = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities: entitiesA,
      regions: [
        makeRegion('busan', { 'co-a': 8, 'co-b': 5, 'co-c': 5 }),
        makeRegion('seoul', { 'co-a': 10, 'co-b': 4, 'co-d': 4 }),
      ],
    });
    const currA = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities: entitiesA,
      regions: [
        makeRegion('busan', { 'co-a': 4, 'co-b': 9, 'co-d': 6 }),
        makeRegion('seoul', { 'co-a': 5, 'co-b': 9, 'co-c': 7 }),
      ],
    });

    const prevB = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities: entitiesB,
      regions: [
        makeRegion('seoul', { 'co-d': 4, 'co-b': 4, 'co-a': 10 }),
        makeRegion('busan', { 'co-c': 5, 'co-b': 5, 'co-a': 8 }),
      ],
    });
    const currB = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities: entitiesB,
      regions: [
        makeRegion('seoul', { 'co-c': 7, 'co-b': 9, 'co-a': 5 }),
        makeRegion('busan', { 'co-d': 6, 'co-b': 9, 'co-a': 4 }),
      ],
    });

    const jsonA = JSON.stringify(buildWeeklyChanges(currA, prevA), null, 2) + '\n';
    const jsonB = JSON.stringify(buildWeeklyChanges(currB, prevB), null, 2) + '\n';
    expect(jsonA).toBe(jsonB);
  });

  it('passes --check on both LF and CRLF serialized files', async () => {
    const dir = createTempDir('genrank-weekly-eol-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });

    const entities = makeBaseEntities();
    const prev = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 5 })],
    });
    const curr = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 5, 'co-b': 10 })],
    });

    writeFileSync(join(historyDir, '2026-12-27.json'), JSON.stringify(prev, null, 2) + '\n', 'utf8');
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(curr, null, 2) + '\n', 'utf8');

    const paths = { dataDir, outputPath, expectedRegionCount: 1 };
    const generated = await syncWeeklyChanges(paths);
    const lfContent = readFileSync(outputPath, 'utf8');
    expect(lfContent).not.toContain('\r\n');
    await expect(syncWeeklyChanges({ ...paths, check: true })).resolves.toEqual(generated);

    const crlfContent = lfContent.replaceAll('\n', '\r\n');
    writeFileSync(outputPath, crlfContent, 'utf8');
    await expect(syncWeeklyChanges({ ...paths, check: true })).resolves.toEqual(generated);
  });

  it('handles entity kind transitions, threshold entry, removed displayName updates, and blank displayName fallback', () => {
    const prevEntities: Snapshot['entities'] = {
      'co-switch': makeEntity('전환유지', '전환유지', 'mover', 'f1'),
      'co-blank': makeEntity('공백폴백', '   ', 'mover', 'f2'),
      'co-empty': makeEntity('빈문자폴백', '이전 표시명', 'mover', 'f3'),
      'co-exclude': makeEntity('제외전환', '제외전환', 'mover', 'f4'),
      'co-renamed-removed': makeEntity('이름변경업체', '구이름', 'mover', 'f5'),
      'co-deleted-removed': makeEntity('삭제업체', '삭제예정', 'mover', 'f6'),
      'co-promote': makeEntity('승격업체', '승격업체', 'unreviewed', 'f7'),
      'co-enter': makeEntity('신규진입', '   ', 'mover', 'f8'),
    };
    const currEntities: Snapshot['entities'] = {
      'co-switch': makeEntity('전환유지', '전환유지', 'platform', 'f1'),
      'co-blank': makeEntity('공백폴백', '   ', 'mover', 'f2'),
      'co-empty': makeEntity('빈문자폴백', '현재 표시명', 'mover', 'f3'),
      'co-exclude': makeEntity('제외전환', '제외전환', 'exclude', 'f4'),
      'co-renamed-removed': makeEntity('이름변경업체', '신이름', 'mover', 'f5'),
      'co-promote': makeEntity('승격업체', '승격업체', 'mover', 'f7'),
      'co-enter': makeEntity('신규진입', '   ', 'mover', 'f8'),
    };

    const previous = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities: prevEntities,
      regions: [
        makeRegion('seoul', {
          'co-switch': 10,
          'co-blank': 9,
          'co-empty': 8,
          'co-promote': 7,
          'co-exclude': 6,
          'co-renamed-removed': 5,
          'co-deleted-removed': 4,
          'co-enter': 1,
        }),
      ],
    });
    const current = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities: currEntities,
      regions: [
        makeRegion('seoul', {
          'co-switch': 10,
          'co-blank': 9,
          'co-empty': 8,
          'co-promote': 7,
          'co-exclude': 6,
          'co-renamed-removed': 1,
          'co-enter': 2,
        }),
      ],
    });

    current.entities['co-empty'].displayName = '';
    const result = buildWeeklyChanges(current, previous);
    expect(result.available).toBe(true);
    expect(result.regions.seoul).toEqual({
      added: [
        { companyId: 'co-promote', name: '승격업체', rank: 4 },
        { companyId: 'co-enter', name: '신규진입', rank: 5 },
      ],
      removed: [
        { companyId: 'co-exclude', name: '제외전환', previousRank: 4 },
        { companyId: 'co-renamed-removed', name: '신이름', previousRank: 5 },
        { companyId: 'co-deleted-removed', name: '삭제예정', previousRank: 6 },
      ],
      rankChanges: [],
    });

    const rankedCurr = rankRegionCandidates(current, current.regions[0]);
    expect(rankedCurr.get('co-blank')?.name).toBe('공백폴백');
    expect(rankedCurr.get('co-empty')?.name).toBe('빈문자폴백');
  });

  it('handles 2-way, 3-way, all-tied scenarios, weekly trials changes, and non-positive trials+6 safely', () => {
    const entities: Snapshot['entities'] = {
      'co-a': makeEntity('A', 'A', 'mover', 'a'),
      'co-b': makeEntity('B', 'B', 'mover', 'b'),
      'co-c': makeEntity('C', 'C', 'mover', 'c'),
      'co-d': makeEntity('D', 'D', 'mover', 'd'),
    };

    // 1) 1,2,2,4 -> 1,2,3,4
    const twoTiePrev = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 5, 'co-c': 5, 'co-d': 3 })],
    });
    const twoTieCurr = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-c': 6, 'co-b': 5, 'co-d': 3 })],
    });
    expect(buildWeeklyChanges(twoTieCurr, twoTiePrev).regions.seoul.rankChanges).toEqual([
      { companyId: 'co-b', name: 'B', previousRank: 2, rank: 3, delta: -1 },
    ]);

    // 2) 3자 동률(1,1,1,4) 해체 및 합류 + 전원 동률 + trials 변경(12 -> 24)
    const threeTie = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [
        makeRegion('split', { 'co-a': 8, 'co-b': 8, 'co-c': 8, 'co-d': 4 }, 12),
        makeRegion('merge', { 'co-a': 10, 'co-b': 8, 'co-c': 6, 'co-d': 4 }, 12),
        makeRegion('all-tied', { 'co-a': 5, 'co-b': 5, 'co-c': 5 }, 12),
        makeRegion('trials-change', { 'co-a': 9, 'co-b': 6, 'co-c': 3 }, 12),
      ],
    });
    const threeTieNext = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [
        makeRegion('split', { 'co-a': 10, 'co-b': 8, 'co-c': 6, 'co-d': 4 }, 24),
        makeRegion('merge', { 'co-a': 8, 'co-b': 8, 'co-c': 8, 'co-d': 4 }, 24),
        makeRegion('all-tied', { 'co-c': 9, 'co-b': 9, 'co-a': 9 }, 24),
        makeRegion('trials-change', { 'co-a': 9, 'co-b': 6, 'co-c': 3 }, 24),
      ],
    });

    const complexResult = buildWeeklyChanges(threeTieNext, threeTie);
    expect(complexResult.regions.split.rankChanges).toEqual([
      { companyId: 'co-c', name: 'C', previousRank: 1, rank: 3, delta: -2 },
      { companyId: 'co-b', name: 'B', previousRank: 1, rank: 2, delta: -1 },
    ]);
    expect(complexResult.regions.merge.rankChanges).toEqual([
      { companyId: 'co-c', name: 'C', previousRank: 3, rank: 1, delta: 2 },
      { companyId: 'co-b', name: 'B', previousRank: 2, rank: 1, delta: 1 },
    ]);
    expect(complexResult.regions['all-tied'].rankChanges).toEqual([]);
    expect(complexResult.regions['trials-change'].rankChanges).toEqual([]);

    // 3) 비정상 trials <= -6 입력에서도 NaN/역전 없이 mentions 내림차순 + companyId 오름차순 유지
    const weirdRegion = {
      ...makeRegion('weird', { 'co-b': 4, 'co-a': 10, 'co-c': 4 }, 24),
      trials: -6,
    };
    const weirdRanked = rankRegionCandidates(
      { weekStart: '2027-01-03', fetchedAt: '2027-01-05T01:17:00.000Z', entities, regions: [weirdRegion] },
      weirdRegion,
    );
    expect([...weirdRanked.values()].map(({ companyId, rank }) => ({ companyId, rank }))).toEqual([
      { companyId: 'co-a', rank: 1 },
      { companyId: 'co-b', rank: 2 },
      { companyId: 'co-c', rank: 2 },
    ]);
  });

  it('ignores prototype property keys in region mentions without throwing', () => {
    const entities = makeBaseEntities();
    const mentionsWithProto = JSON.parse(
      '{"__proto__":20,"constructor":15,"toString":12,"co-a":6,"co-b":4}',
    ) as Record<string, number>;

    const prev = {
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', mentionsWithProto)],
    };
    const curr = {
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', mentionsWithProto)],
    };

    const result = buildWeeklyChanges(curr, prev);
    expect(result.available).toBe(true);
    expect(result.regions.seoul).toEqual({ added: [], removed: [], rankChanges: [] });
    expect([...rankRegionCandidates(curr, curr.regions[0]).keys()]).toEqual(['co-a', 'co-b']);
  });

  it('returns exit code 0 on matching LF/CRLF files and exit code 1 on missing or mismatched files via CLI', () => {
    const dir = createTempDir('genrank-weekly-cli-');
    const dataDir = join(dir, 'data');
    const historyDir = join(dataDir, 'history');
    const outputPath = join(dir, 'weekly-changes.json');
    mkdirSync(historyDir, { recursive: true });

    const entities = makeBaseEntities();
    const prev = makeSnapshot({
      weekStart: '2026-12-20',
      fetchedAt: '2026-12-23T00:00:00.000Z',
      entities,
      regions: make32Regions(),
    });
    const currentRegions = make32Regions();
    currentRegions[0].mentions['co-c'] = 4;
    const curr = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: currentRegions,
    });

    writeFileSync(join(historyDir, '2026-12-20.json'), JSON.stringify(prev, null, 2) + '\n', 'utf8');
    writeFileSync(join(dataDir, 'snapshot.json'), JSON.stringify(curr, null, 2) + '\n', 'utf8');

    const scriptPath = join(repoRoot, 'scripts', 'weekly-changes.ts');
    const runCli = (extraArgs: string[]) =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', scriptPath, '--data-dir', dataDir, '--output', outputPath, ...extraArgs],
        { cwd: repoRoot, encoding: 'utf8' },
      );

    // 파일 부재 시 --check -> exit code 1
    expect(runCli(['--check']).status).toBe(1);

    // 생성 -> exit code 0
    expect(runCli([]).status).toBe(0);

    // LF 일치 --check -> exit code 0
    expect(runCli(['--check']).status).toBe(0);

    // CRLF 일치 --check -> exit code 0
    const lf = readFileSync(outputPath, 'utf8');
    writeFileSync(outputPath, lf.replaceAll('\n', '\r\n'), 'utf8');
    expect(runCli(['--check']).status).toBe(0);

    // 내용 불일치 --check -> exit code 1
    writeFileSync(outputPath, lf.replace('"regionsChanged": 1', '"regionsChanged": 99'), 'utf8');
    expect(runCli(['--check']).status).toBe(1);
  });

  it('wires refresh.yml and git-usage.ts to rebuild, block inconsistent commits on failure, and isolate untracked files', async () => {
    const workflow = readFileSync(join(repoRoot, '.github', 'workflows', 'refresh.yml'), 'utf8').replaceAll(
      '\r\n',
      '\n',
    );
    const factsIdx = workflow.indexOf('- name: Build new facts');
    const changesIdx = workflow.indexOf('- name: Build weekly changes');
    const commitIdx = workflow.indexOf('- name: Commit snapshot and usage');
    expect(factsIdx).toBeGreaterThan(-1);
    expect(changesIdx).toBeGreaterThan(factsIdx);
    expect(commitIdx).toBeGreaterThan(changesIdx);

    const changesStep = workflow.slice(changesIdx, commitIdx);
    expect(changesStep).toContain('id: weekly_changes');
    expect(changesStep).toContain("if: github.event_name != 'push' && github.ref == 'refs/heads/main'");
    expect(changesStep).toContain('git status --porcelain -- data/history/ data/weekly-history.json');
    expect(changesStep).toContain('npm run facts:weekly || ! npm run check:weekly-changes');
    expect(changesStep).toContain('::error::');
    expect(workflow.slice(commitIdx)).toContain("WEEKLY_CHANGES_FAILED: ${{ steps.weekly_changes.outcome != 'success' }}");
    expect(changesStep).toContain('exit 1');

    const entities = makeBaseEntities();
    const baseSnapshot = makeSnapshot({
      weekStart: '2026-12-27',
      fetchedAt: '2026-12-30T21:45:21.816Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 10, 'co-b': 6 })],
    });
    const nextSnapshot = makeSnapshot({
      weekStart: '2027-01-03',
      fetchedAt: '2027-01-05T01:17:00.000Z',
      entities,
      regions: [makeRegion('seoul', { 'co-a': 6, 'co-b': 10 })],
    });

    // Case 1 (격리): collected=false -> tracked weekly-changes.json을 HEAD로 복원하고 usage.json만 커밋한다.
    {
      const { root, remote, work, git } = setupGitRepo({ seedWeeklyChanges: true, baseSnapshot });
      writeFileSync(
        join(work, 'data', 'history', `${baseSnapshot.weekStart}.json`),
        JSON.stringify(baseSnapshot, null, 2) + '\n',
        'utf8',
      );
      writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
      await syncWeeklyChanges({
        dataDir: join(work, 'data'),
        outputPath: join(work, 'src', 'data', 'weekly-changes.json'),
        expectedRegionCount: 1,
      });
      writeFileSync(
        join(work, 'data', 'usage.json'),
        JSON.stringify({ weeks: { '2027-W01': { calls: 3, runs: 1, updatedAt: '2027-01-05T01:17:00.000Z' } } }, null, 2) +
          '\n',
        'utf8',
      );

      expect(await commitRefreshAndPush({ cwd: work, collected: false, reserved: 'true' })).toBe(true);
      expect(
        JSON.parse(git(['--git-dir', remote, 'show', 'main:src/data/weekly-changes.json'], root)).available,
      ).toBe(false);
    }

    // Case 2 (격리): collected=true -> snapshot.json, history, weekly-changes.json을 함께 커밋한다.
    {
      const { root, remote, work, git } = setupGitRepo({ seedWeeklyChanges: true, baseSnapshot });
      writeFileSync(
        join(work, 'data', 'history', `${baseSnapshot.weekStart}.json`),
        JSON.stringify(baseSnapshot, null, 2) + '\n',
        'utf8',
      );
      writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
      await syncWeeklyChanges({
        dataDir: join(work, 'data'),
        outputPath: join(work, 'src', 'data', 'weekly-changes.json'),
        expectedRegionCount: 1,
      });
      writeFileSync(
        join(work, 'data', 'usage.json'),
        JSON.stringify(
          { weeks: { '2027-W01': { calls: 48, runs: 2, updatedAt: '2027-01-05T01:20:00.000Z' } } },
          null,
          2,
        ) + '\n',
        'utf8',
      );

      expect(await commitRefreshAndPush({ cwd: work, collected: true, reserved: 'true' })).toBe(true);
      const committedChanges = JSON.parse(
        git(['--git-dir', remote, 'show', 'main:src/data/weekly-changes.json'], root),
      );
      expect(committedChanges.available).toBe(true);
      expect(committedChanges.previousWeek).toBe('2026-12-27');
      expect(committedChanges.currentWeek).toBe('2027-01-03');
    }

    // Case 3 (격리): HEAD에 weekly-changes.json이 없고 untracked 파일이 존재할 때 collected=false면 커밋하지 않는다.
    {
      const { root, remote, work, git } = setupGitRepo({ seedWeeklyChanges: false, baseSnapshot });
      await syncWeeklyChanges({
        dataDir: join(work, 'data'),
        outputPath: join(work, 'src', 'data', 'weekly-changes.json'),
        expectedRegionCount: 1,
      });
      writeFileSync(
        join(work, 'data', 'usage.json'),
        JSON.stringify({ weeks: { '2027-W01': { calls: 1, runs: 1, updatedAt: '2027-01-05T01:25:00.000Z' } } }, null, 2) +
          '\n',
        'utf8',
      );

      expect(await commitRefreshAndPush({ cwd: work, collected: false, reserved: 'true' })).toBe(true);
      const treeFiles = git(['--git-dir', remote, 'ls-tree', '-r', '--name-only', 'main'], root)
        .trim()
        .split('\n');
      expect(treeFiles).not.toContain('src/data/weekly-changes.json');
    }

    // Case 4 (격리): WEEKLY_CHANGES_FAILED=true면 collected=true라도 snapshot/history/weekly-changes를 커밋하지 않고 usage만 커밋한다.
    {
      const { root, remote, work, git } = setupGitRepo({ seedWeeklyChanges: true, baseSnapshot });
      writeFileSync(
        join(work, 'data', 'history', `${baseSnapshot.weekStart}.json`),
        JSON.stringify(baseSnapshot, null, 2) + '\n',
        'utf8',
      );
      writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
      writeFileSync(
        join(work, 'data', 'usage.json'),
        JSON.stringify({ weeks: { '2027-W01': { calls: 20, runs: 1, updatedAt: '2027-01-05T01:30:00.000Z' } } }, null, 2) +
          '\n',
        'utf8',
      );

      writeFileSync(join(work, 'data', 'weekly-diff.json'), '{}\n', 'utf8');
      writeFileSync(join(work, 'src', 'data', 'new-facts.json'), '{}\n', 'utf8');
      expect(await commitRefreshAndPush({
        cwd: work, collected: true, historyUpdated: true, weeklyChangesFailed: true, reserved: 'true',
      })).toBe(true);

      expect(JSON.parse(git(['--git-dir', remote, 'show', 'main:data/snapshot.json'], root)).weekStart).toBe(
        '2026-12-27',
      );
      expect(
        JSON.parse(git(['--git-dir', remote, 'show', 'main:src/data/weekly-changes.json'], root)).available,
      ).toBe(false);
      const treeFiles = git(['--git-dir', remote, 'ls-tree', '-r', '--name-only', 'main'], root)
        .trim()
        .split('\n');
      expect(treeFiles.some((file) => file.startsWith('data/history/'))).toBe(false);
      expect(treeFiles).not.toContain('data/weekly-diff.json');
      expect(treeFiles).not.toContain('src/data/new-facts.json');
    }

    // 이력만 추가되면 최신 스냅샷을 유지하면서 이력과 주간 변동을 함께 기록한다.
    {
      const { root, remote, work, git } = setupGitRepo({ seedWeeklyChanges: true, baseSnapshot: nextSnapshot });
      const dataDir = join(work, 'data');
      const historyPath = `data/history/${baseSnapshot.weekStart}.json`;
      writeFileSync(join(work, historyPath), JSON.stringify(baseSnapshot, null, 2) + '\n', 'utf8');
      const changes = await syncWeeklyChanges({
        dataDir, outputPath: join(work, 'src', 'data', 'weekly-changes.json'), expectedRegionCount: 1,
      });
      expect(changes.available).toBe(true);
      expect(await commitRefreshAndPush({ cwd: work, collected: false, historyUpdated: true, reserved: 'true' })).toBe(true);
      expect(JSON.parse(git(['--git-dir', remote, 'show', 'main:data/snapshot.json'], root))).toEqual(nextSnapshot);
      expect(JSON.parse(git(['--git-dir', remote, 'show', `main:${historyPath}`], root))).toEqual(baseSnapshot);
      expect(JSON.parse(git(['--git-dir', remote, 'show', 'main:src/data/weekly-changes.json'], root))).toEqual(changes);
    }
  }, 30_000);
});
