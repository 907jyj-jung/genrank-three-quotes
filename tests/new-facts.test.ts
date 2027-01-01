import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import data from '../data/snapshot.json';
import { commitRefreshAndPush } from '../scripts/git-usage';
import { buildNewFacts, syncNewFacts } from '../scripts/new-facts';
import factsFile from '../src/data/new-facts.json';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const snapshot = snapshotSchema.parse(data);
const [condition] = snapshot.conditions;
const [region] = snapshot.regions;
const entity = Object.values(snapshot.entities)[0];
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function createNextWeekSnapshot(): Snapshot {
  const nextRegions = snapshot.regions.slice(0, 6).map((item, index) => ({
    ...item,
    mentions: index < 3
      ? { moverA: 5, moverB: 2, platformA: 4 }
      : index === 3
        ? { moverC: 4, platformA: 3 }
        : index === 4
          ? { moverD: 3 }
          : { platformA: 6 },
  }));
  const nextConditions = snapshot.conditions.slice(0, 3).map((item, index) => ({
    ...item,
    mentions: index === 0
      ? { moverA: 10, moverB: 5, platformA: 8 }
      : index === 1
        ? { moverA: 7, moverC: 4, platformA: 6 }
        : { moverA: 6, moverD: 3 },
  }));
  return snapshotSchema.parse({
    ...snapshot,
    weekStart: '2027-01-03',
    fetchedAt: '2027-01-05T01:17:00.000Z',
    window: { from: '2026-12-13', to: '2027-01-03' },
    entities: {
      moverA: { ...entity, name: '가나다이사', kind: 'mover', family: 'ganada' },
      moverB: { ...entity, name: '나라이사', kind: 'mover', family: 'nara' },
      moverC: { ...entity, name: '다람이사', kind: 'mover', family: 'daram' },
      moverD: { ...entity, name: '라온이사', kind: 'mover', family: 'raon' },
      platformA: { ...entity, name: '중개앱A', kind: 'platform', family: 'app-a' },
    },
    regions: nextRegions,
    conditions: nextConditions,
  });
}

const example: Snapshot = {
  ...snapshot,
  entities: {
    alpha: { ...entity, kind: 'mover', family: 'alpha' },
    alphaBranch: { ...entity, kind: 'mover', family: 'alpha' },
    beta: { ...entity, kind: 'mover', family: 'beta' },
    gamma: { ...entity, kind: 'mover', family: 'gamma' },
    app: { ...entity, kind: 'platform', family: 'app' },
    unknown: { ...entity, kind: 'unreviewed', family: 'unknown' },
  },
  regions: [
    { ...region, slug: 'a', mentions: { alpha: 2, app: 1 } },
    { ...region, slug: 'b', mentions: { alphaBranch: 3, app: 1 } },
    { ...region, slug: 'c', mentions: { beta: 2, app: 1 } },
    { ...region, slug: 'd', mentions: { beta: 0, app: 5, unknown: 2 } },
  ],
  conditions: [
    { ...condition, slug: 'first', mentions: { alpha: 3, alphaBranch: 2, beta: 3, app: 20 } },
    { ...condition, slug: 'second', mentions: { alphaBranch: 4, beta: 0, gamma: 6 } },
  ],
};

describe('new facts', () => {
  it('reproduces the stored artifact from the committed snapshot', () => {
    expect(buildNewFacts(snapshot)).toEqual(factsFile);
  });

  it('counts each eligible region pair once and treats branches as the same brand', () => {
    const fact = buildNewFacts(example).facts.find(({ id }) => id === 'regional-mover-gaps');
    expect(fact?.values).toEqual({
      regionCountWithMovers: 3,
      regionPairCount: 3,
      noSharedMoverPairCount: 2,
      sharedPlatformAmongNoSharedMoverPairCount: 2,
      noSharedMoverPairPct: 66.7,
    });
  });

  it('counts a brand once per condition and sums its mentions across aliases', () => {
    const fact = buildNewFacts(example).facts.find(({ id }) => id === 'movers-across-conditions');
    expect(fact?.values).toEqual({
      conditionCount: 2,
      moverFamilyCount: 3,
      moverFamilyInEveryConditionCount: 1,
      mentionsOfMoversInEveryCondition: 9,
      totalMoverMentions: 18,
      mentionsOfMoversInEveryConditionPct: 50,
    });
    expect(fact?.detail).toContain('전국 질문 2개의 이사업체 언급 18건 중 9건(50.0%)');
  });

  it('hides the headline when every denominator is zero', () => {
    const empty = buildNewFacts({ ...example, regions: [example.regions[0]], conditions: [] });
    expect(empty.facts).toEqual([]);
    expect(empty.headline).toBe('');
    expect(empty.headlineNote).toBe('');
    expect(empty.value).toBe(0);
    expect(empty.unit).toBe('');
    expect(empty.computedAt).toBe(example.fetchedAt);
  });

  it('falls back to the national fact when no region pair can be compared', () => {
    const national = buildNewFacts({ ...example, regions: [example.regions[0]] });
    expect(national.facts.map(({ id }) => id)).toEqual(['movers-across-conditions']);
    expect(national.headline).toBe(national.facts[0].sentence);
    expect(national.headlineNote).toBe('저장된 조건별 상위 20개 후보 기준');
    expect(national.value).toBe(1);
    expect(national.unit).toBe('곳');
  });

  it('provides the top-level fields the screen reads', () => {
    expect(Object.keys(factsFile)).toEqual(['schemaVersion', 'weekStart', 'headline', 'headlineNote', 'value', 'unit', 'source', 'computedAt', 'generatedFrom', 'facts']);
    expect(factsFile.schemaVersion).toBe(1);
    expect(factsFile.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(typeof factsFile.headline).toBe('string');
    expect(factsFile.headline.trim()).not.toBe('');
    expect(Array.from(factsFile.headline).length).toBeLessThanOrEqual(45);
    expect(factsFile.headline).toBe(factsFile.facts[0].sentence);
    expect(typeof factsFile.headlineNote).toBe('string');
    expect(factsFile.headlineNote.trim()).not.toBe('');
    expect(Number.isFinite(factsFile.value)).toBe(true);
    if (factsFile.facts[0].id === 'regional-mover-gaps') {
      expect(factsFile.headlineNote).toBe('저장된 지역별 상위 8개 후보 기준');
      expect(factsFile.value).toBe(factsFile.facts[0].values.noSharedMoverPairCount);
      expect(factsFile.unit).toBe('쌍');
    } else {
      expect(factsFile.headlineNote).toBe('저장된 조건별 상위 20개 후보 기준');
      expect(factsFile.value).toBe(factsFile.facts[0].values.moverFamilyInEveryConditionCount);
      expect(factsFile.unit).toBe('곳');
    }
    expect(factsFile.source).toEqual({ file: 'data/snapshot.json', script: 'scripts/new-facts.ts', command: 'npm run facts:new' });
    expect(factsFile.computedAt).toBe(snapshot.fetchedAt);
    expect(factsFile.generatedFrom).toEqual(['data/snapshot.json']);
  });

  it('matches snapshot-derived invariants for any week and pins confirmed baseline numbers on 2026-12-27', () => {
    const regional = factsFile.facts.find(({ id }) => id === 'regional-mover-gaps');
    const national = factsFile.facts.find(({ id }) => id === 'movers-across-conditions');

    if (regional) {
      const regionCountWithMovers = regional.values.regionCountWithMovers!;
      const regionPairCount = regional.values.regionPairCount!;
      const noSharedMoverPairCount = regional.values.noSharedMoverPairCount!;
      const sharedPlatformAmongNoSharedMoverPairCount = regional.values.sharedPlatformAmongNoSharedMoverPairCount!;
      const noSharedMoverPairPct = regional.values.noSharedMoverPairPct!;
      const expectedRegionsWithMovers = snapshot.regions.filter(({ mentions }) =>
        Object.entries(mentions).some(([id, count]) => count > 0 && snapshot.entities[id]?.kind === 'mover'),
      ).length;
      expect(regionCountWithMovers).toBe(expectedRegionsWithMovers);
      expect(regionPairCount).toBe((regionCountWithMovers * (regionCountWithMovers - 1)) / 2);
      expect(noSharedMoverPairCount).toBeGreaterThanOrEqual(0);
      expect(noSharedMoverPairCount).toBeLessThanOrEqual(regionPairCount);
      expect(sharedPlatformAmongNoSharedMoverPairCount).toBeGreaterThanOrEqual(0);
      expect(sharedPlatformAmongNoSharedMoverPairCount).toBeLessThanOrEqual(noSharedMoverPairCount);
      expect(noSharedMoverPairPct).toBe(Math.round((noSharedMoverPairCount * 1000) / regionPairCount) / 10);
    }

    if (national) {
      const conditionCount = national.values.conditionCount!;
      const moverFamilyCount = national.values.moverFamilyCount!;
      const moverFamilyInEveryConditionCount = national.values.moverFamilyInEveryConditionCount!;
      const mentionsOfMoversInEveryCondition = national.values.mentionsOfMoversInEveryCondition!;
      const totalMoverMentions = national.values.totalMoverMentions!;
      const mentionsOfMoversInEveryConditionPct = national.values.mentionsOfMoversInEveryConditionPct!;
      const expectedTotalMentions = snapshot.conditions.reduce(
        (sum, { mentions }) => sum + Object.entries(mentions).reduce(
          (inner, [id, count]) => inner + (count > 0 && snapshot.entities[id]?.kind === 'mover' ? count : 0),
          0,
        ),
        0,
      );
      expect(conditionCount).toBe(snapshot.conditions.length);
      expect(totalMoverMentions).toBe(expectedTotalMentions);
      expect(moverFamilyInEveryConditionCount).toBeGreaterThanOrEqual(0);
      expect(moverFamilyInEveryConditionCount).toBeLessThanOrEqual(moverFamilyCount);
      expect(mentionsOfMoversInEveryCondition).toBeGreaterThanOrEqual(0);
      expect(mentionsOfMoversInEveryCondition).toBeLessThanOrEqual(totalMoverMentions);
      expect(mentionsOfMoversInEveryConditionPct).toBe(Math.round((mentionsOfMoversInEveryCondition * 1000) / totalMoverMentions) / 10);
    }

    if (snapshot.weekStart === '2026-12-27') {
      expect(regional?.values).toMatchObject({ regionPairCount: 496, noSharedMoverPairCount: 201, sharedPlatformAmongNoSharedMoverPairCount: 178 });
      expect(national?.values).toMatchObject({ moverFamilyCount: 12, moverFamilyInEveryConditionCount: 3, conditionCount: 7, totalMoverMentions: 258, mentionsOfMoversInEveryCondition: 189 });
    }
  });

  it('recomputes new-facts.json and preserves consistency when a next-week snapshot arrives', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'genrank-next-week-'));
    tempDirs.push(dir);
    const sourcePath = join(dir, 'snapshot.json');
    const outputPath = join(dir, 'new-facts.json');
    const nextSnapshot = createNextWeekSnapshot();

    writeFileSync(sourcePath, JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
    writeFileSync(outputPath, JSON.stringify(factsFile, null, 2) + '\n', 'utf8');

    // Before regeneration, check fails because new-facts.json still reflects the prior week.
    await expect(syncNewFacts({ sourcePath, outputPath, check: true })).rejects.toThrow();

    const updated = await syncNewFacts({ sourcePath, outputPath, check: false });
    await expect(syncNewFacts({ sourcePath, outputPath, check: true })).resolves.toEqual(updated);

    const written = JSON.parse(readFileSync(outputPath, 'utf8'));
    expect(written).toEqual(updated);
    expect(written.weekStart).toBe('2027-01-03');
    expect(written.computedAt).toBe('2027-01-05T01:17:00.000Z');
    expect(written.headline).toBe('AI 지역 질문 10쌍 중 7쌍은 공통 이사업체 0곳');
    expect(written.headlineNote).toBe('저장된 지역별 상위 8개 후보 기준');
    expect(written.value).toBe(7);
    expect(written.unit).toBe('쌍');
    expect(written.facts[0].values).toEqual({
      regionCountWithMovers: 5,
      regionPairCount: 10,
      noSharedMoverPairCount: 7,
      sharedPlatformAmongNoSharedMoverPairCount: 3,
      noSharedMoverPairPct: 70,
    });
    expect(written.facts[0].limitations).toContain('2026-12-13~2027-01-03');
    expect(written.facts[1].values).toEqual({
      conditionCount: 3,
      moverFamilyCount: 4,
      moverFamilyInEveryConditionCount: 1,
      mentionsOfMoversInEveryCondition: 23,
      totalMoverMentions: 35,
      mentionsOfMoversInEveryConditionPct: 65.7,
    });
    expect(written.facts[1].detail).toContain('전국 질문 3개의 이사업체 언급 35건 중 23건(65.7%)');
    expect(written.facts[1].limitations).toContain('2026-12-13~2027-01-03');
  });

  it('wires refresh.yml to regenerate src/data/new-facts.json and commits it atomically with snapshot updates', async () => {
    const workflow = readFileSync(join(repoRoot, '.github', 'workflows', 'refresh.yml'), 'utf8').replaceAll('\r\n', '\n');
    const diffIdx = workflow.indexOf('- name: Build weekly diff');
    const factsIdx = workflow.indexOf('- name: Build new facts');
    const commitIdx = workflow.indexOf('- name: Commit snapshot and usage');
    expect(diffIdx).toBeGreaterThan(-1);
    expect(factsIdx).toBeGreaterThan(diffIdx);
    expect(commitIdx).toBeGreaterThan(factsIdx);
    const factsStep = workflow.slice(factsIdx, commitIdx);
    expect(factsStep).toContain("if: github.event_name != 'push' && github.ref == 'refs/heads/main'");
    expect(factsStep).toContain('npm run facts:new');
    expect(factsStep).toContain('git checkout -- src/data/new-facts.json');

    const root = mkdtempSync(join(tmpdir(), 'genrank-facts-commit-'));
    tempDirs.push(root);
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
    mkdirSync(join(work, 'data'), { recursive: true });
    mkdirSync(join(work, 'src', 'data'), { recursive: true });
    writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    writeFileSync(join(work, 'src', 'data', 'new-facts.json'), JSON.stringify(factsFile, null, 2) + '\n', 'utf8');
    writeFileSync(join(work, 'data', 'usage.json'), '{\n  "weeks": {}\n}\n', 'utf8');
    git(['add', 'data/snapshot.json', 'src/data/new-facts.json', 'data/usage.json'], work);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'seed'], work);
    git(['push', '-q', 'origin', 'HEAD:main'], work);

    // Case 1: collection fails (collected=false) -> restores both snapshot.json and new-facts.json, commits only usage.json.
    const nextSnapshot = createNextWeekSnapshot();
    writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
    await syncNewFacts({
      sourcePath: join(work, 'data', 'snapshot.json'),
      outputPath: join(work, 'src', 'data', 'new-facts.json'),
    });
    writeFileSync(
      join(work, 'data', 'usage.json'),
      JSON.stringify({ weeks: { '2027-W01': { calls: 3, runs: 1, updatedAt: '2027-01-05T01:17:00.000Z' } } }, null, 2) + '\n',
      'utf8',
    );
    expect(await commitRefreshAndPush({ cwd: work, collected: false, reserved: 'true' })).toBe(true);
    expect(JSON.parse(git(['--git-dir', remote, 'show', 'main:data/snapshot.json'], root)).weekStart).toBe(snapshot.weekStart);
    expect(JSON.parse(git(['--git-dir', remote, 'show', 'main:src/data/new-facts.json'], root)).weekStart).toBe(snapshot.weekStart);

    // Case 2: collection succeeds (collected=true) -> commits updated snapshot.json and regenerated new-facts.json together.
    writeFileSync(join(work, 'data', 'snapshot.json'), JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
    await syncNewFacts({
      sourcePath: join(work, 'data', 'snapshot.json'),
      outputPath: join(work, 'src', 'data', 'new-facts.json'),
    });
    writeFileSync(
      join(work, 'data', 'usage.json'),
      JSON.stringify({ weeks: { '2027-W01': { calls: 48, runs: 2, updatedAt: '2027-01-05T01:20:00.000Z' } } }, null, 2) + '\n',
      'utf8',
    );
    expect(await commitRefreshAndPush({ cwd: work, collected: true, reserved: 'true' })).toBe(true);
    const committedSnapshot = snapshotSchema.parse(JSON.parse(git(['--git-dir', remote, 'show', 'main:data/snapshot.json'], root)));
    const committedFacts = JSON.parse(git(['--git-dir', remote, 'show', 'main:src/data/new-facts.json'], root));
    expect(committedSnapshot.weekStart).toBe('2027-01-03');
    expect(committedFacts).toEqual(buildNewFacts(committedSnapshot));
  });

  it('provides the required fields and counts spaces in each published sentence', () => {
    expect(factsFile.schemaVersion).toBe(1);
    expect(factsFile.weekStart).toBe(snapshot.weekStart);
    expect(factsFile.generatedFrom).toEqual(['data/snapshot.json']);
    expect(factsFile.facts).toHaveLength(2);
    for (const fact of factsFile.facts) {
      expect(fact.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(fact.sentence).toMatch(/\d/);
      expect(Array.from(fact.sentence).length).toBeGreaterThanOrEqual(10);
      expect(Array.from(fact.sentence).length).toBeLessThanOrEqual(45);
      for (const text of [fact.detail, fact.method, fact.limitations]) expect(text.trim()).not.toBe('');
      const values = Object.values(fact.values);
      expect(values.length).toBeGreaterThan(0);
      expect(values.every(Number.isFinite)).toBe(true);
      expect(fact.sources.length).toBeGreaterThan(0);
      for (const source of fact.sources) {
        expect(factsFile.generatedFrom).toContain(source.file);
        expect(source.fields.trim()).not.toBe('');
      }
    }
  });
});
