import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const workflowText = readFileSync(join(repoRoot, '.github', 'workflows', 'refresh.yml'), 'utf8');

function findBash(): string {
  if (process.platform !== 'win32') return 'bash';
  const candidates = [
    process.env.GIT_BASH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
  ].filter((value): value is string => !!value);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const where = spawnSync('where', ['git'], { encoding: 'utf8' });
  const gitExe = where.stdout?.split(/\r?\n/).find(Boolean)?.trim();
  if (gitExe) {
    const derived = join(dirname(dirname(gitExe)), 'bin', 'bash.exe');
    if (existsSync(derived)) return derived;
  }
  throw new Error('Could not find bash executable for workflow tests');
}

const BASH = findBash();

function extractStepRun(yaml: string, matcher: RegExp): string {
  const lines = yaml.split(/\r?\n/);
  let inStep = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*-\s+(?:name|id|uses|run):/.test(line)) {
      inStep = matcher.test(line);
      continue;
    }
    if (!inStep) {
      if (matcher.test(line)) inStep = true;
      continue;
    }
    if (/^\s*run:\s*\|\s*$/.test(line)) {
      const block: string[] = [];
      let baseIndent: number | null = null;
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j];
        if (!next.trim()) {
          block.push('');
          continue;
        }
        const indent = next.match(/^\s*/)?.[0].length ?? 0;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        block.push(next.slice(baseIndent));
      }
      return block.join('\n');
    }
    const inline = /^\s*run:\s*([^\s|>].*)$/.exec(line);
    if (inline) return inline[1].trim();
  }
  throw new Error(`Step matching ${matcher} not found in refresh.yml`);
}

const collectScript = extractStepRun(workflowText, /^\s*id:\s*collect\s*$/);
const commitScript = extractStepRun(workflowText, /^\s*-\s*name:\s*Commit snapshot and usage\s*$/);

let sharedRoot = '';
let sharedSeed = '';
let sharedPreloadUrl = '';
let sharedEmptyGitConfig = '';
const tempRoots: string[] = [];

function seedEnv(root: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? process.env.Path ?? '',
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? root,
    USERPROFILE: process.env.USERPROFILE ?? root,
    SystemRoot: process.env.SystemRoot ?? 'C:\\Windows',
    TEMP: process.env.TEMP ?? tmpdir(),
    TMP: process.env.TMP ?? tmpdir(),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: sharedEmptyGitConfig,
  };
}

function createSeedRepo(sourceRepo: string, destDir: string, root: string): string {
  const env = seedEnv(root);
  const git = (args: string[], cwd: string, allowFail = false) => {
    const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    if (res.status !== 0 && !allowFail) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res;
  };
  git(['clone', '-q', '--no-hardlinks', sourceRepo, destDir], root);
  // Workflow scenarios use main, including when CI runs on a pull request or a detached HEAD.
  git(['checkout', '-q', '-B', 'main'], destDir);
  for (const rel of [
    '.github/workflows/refresh.yml',
    '.gitignore',
    'scripts/collect-history.ts',
    'scripts/collect.ts',
    'scripts/history.ts',
    'scripts/new-facts.ts',
    'scripts/usage.ts',
    'scripts/git-usage.ts',
    'src/data/new-facts.json',
    'src/lib/budget.ts',
  ]) {
    const srcPath = join(repoRoot, rel);
    if (!existsSync(srcPath)) continue;
    const dstPath = join(destDir, rel);
    mkdirSync(dirname(dstPath), { recursive: true });
    writeFileSync(dstPath, readFileSync(srcPath));
  }
  mkdirSync(join(destDir, 'data'), { recursive: true });
  writeFileSync(join(destDir, 'data', 'usage.json'), '{\n  "weeks": {}\n}\n', 'utf8');
  rmSync(join(destDir, 'data', 'weekly-history.json'), { force: true });
  rmSync(join(destDir, 'data', 'history-backfill-attempt.json'), { force: true });
  git(['add', '-A'], destDir);
  if (git(['diff', '--cached', '--quiet'], destDir, true).status !== 0) {
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'seed'], destDir);
  }
  return destDir;
}

it('builds the weekly diff after the guarded backfill and before committing on non-push refreshes', () => {
  const backfill = workflowText.indexOf('- name: Backfill weekly history');
  const diff = workflowText.indexOf('- name: Build weekly diff');
  const commit = workflowText.indexOf('- name: Commit snapshot and usage');
  expect(workflowText.indexOf('id: collect')).toBeLessThan(backfill);
  expect(backfill).toBeLessThan(diff);
  expect(diff).toBeLessThan(commit);
  expect(commit).toBeLessThan(workflowText.indexOf('- run: npm run build'));
  for (const step of [workflowText.slice(backfill, diff), workflowText.slice(diff, commit)]) {
    expect(step).toContain("if: github.event_name != 'push' && github.ref == 'refs/heads/main'");
    expect(step).toContain('::warning::');
  }
  expect(workflowText.slice(backfill, diff)).toContain('node --import tsx scripts/collect-history.ts --push-reservation');
  expect(workflowText.slice(diff, commit)).toContain('node --import tsx scripts/build-weekly-diff.ts');
  const script = readFileSync(join(repoRoot, 'scripts', 'collect-history.ts'), 'utf8');
  expect(script).toContain("const BACKFILL_DATE = '2027-01-05'");
  expect(script).toContain('if (kstDate !== BACKFILL_DATE) return skip');
});

function createPreload(root: string): string {
  const fixturesDir = join(repoRoot, 'fixtures');
  const preloadPath = join(root, 'preload.mjs');
  const content = `
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const FIX = ${JSON.stringify(fixturesDir)};
const fx = (name) => JSON.parse(fs.readFileSync(path.join(FIX, name + '.json'), 'utf8'));
const origTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...args) => origTimeout(fn, 0, ...args);
net.Socket.prototype.connect = function () { throw new Error('network blocked'); };

globalThis.fetch = async (request) => {
  const url = new URL(String(request));
  const route = url.pathname.slice('/api/v2'.length);
  const cost = route === '/questions/results'
    ? (url.searchParams.get('slugs') || '').split(',').filter(Boolean).length
    : 1;
  fs.appendFileSync(process.env.QA_LOG, cost + '\\n');
  if (process.env.QA_KILL_AT) {
    const count = fs.readFileSync(process.env.QA_LOG, 'utf8').trim().split('\\n').filter(Boolean).length;
    if (count >= Number(process.env.QA_KILL_AT)) process.kill(process.pid, 'SIGKILL');
  }
  if (process.env.QA_FAIL === route) return new Response('{}', { status: 401 });
  if (route === '/runs') return Response.json({ runs: [{ week_start: '2026-12-27', status: 'completed' }] });
  if (route === '/regions') return Response.json(fx('regions'));
  if (route.endsWith('/questions')) return Response.json(fx('questions'));
  if (route === '/questions/results') {
    const slugs = url.searchParams.get('slugs') || '';
    return Response.json(fx(slugs.includes('--') ? 'results-regional' : 'results-national'));
  }
  if (route.endsWith('/graph')) return Response.json(fx('graph'));
  if (route.startsWith('/entities/')) return new Response('{}', { status: 410 });
  throw new Error('unexpected route ' + route);
};

if (process.env.QA_NOW) {
  const RealDate = Date;
  const fixed = RealDate.parse(process.env.QA_NOW);
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(fixed);
    }
    static now() { return fixed; }
  }
  globalThis.Date = FakeDate;
}
`;
  writeFileSync(preloadPath, content, 'utf8');
  return pathToFileURL(preloadPath).href;
}

type RunOpts = {
  force?: boolean;
  now?: string;
  fail?: string;
  kill?: number;
  tz?: string;
  skipCommit?: boolean;
  extraEnv?: Record<string, string>;
};

function spawnAsync(
  cmd: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function createScenario(seedRepo = sharedSeed) {
  const root = mkdtempSync(join(tmpdir(), 'genrank-wf-'));
  tempRoots.push(root);
  const remote = join(root, 'remote.git');
  const log = join(root, 'calls.log');
  writeFileSync(log, '', 'utf8');

  const baseEnv: Record<string, string> = {
    PATH: process.env.PATH ?? process.env.Path ?? '',
    COMSPEC: process.env.COMSPEC ?? process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe',
    PATHEXT: process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD',
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? root,
    USERPROFILE: process.env.USERPROFILE ?? root,
    SystemRoot: process.env.SystemRoot ?? 'C:\\Windows',
    TEMP: process.env.TEMP ?? tmpdir(),
    TMP: process.env.TMP ?? tmpdir(),
    ASTRO_TELEMETRY_DISABLED: '1',
    npm_config_cache: join(root, 'npm-cache'),
    npm_config_offline: 'true',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: sharedEmptyGitConfig,
    MSYS_NO_PATHCONV: '1',
    MSYS2_ARG_CONV_EXCL: '*',
  };

  function shSync(cmd: string, args: string[], cwd: string, env: Record<string, string> = {}, allowFail = false) {
    const res = spawnSync(cmd, args, { cwd, env: { ...baseEnv, ...env }, encoding: 'utf8' });
    if (res.status !== 0 && !allowFail) {
      throw new Error(`${cmd} ${args.join(' ')} failed (${res.status}):\n${res.stdout}\n${res.stderr}`);
    }
    return res;
  }

  async function sh(cmd: string, args: string[], cwd: string, env: Record<string, string> = {}, allowFail = false) {
    const res = await spawnAsync(cmd, args, cwd, { ...baseEnv, ...env });
    if (res.status !== 0 && !allowFail) {
      throw new Error(`${cmd} ${args.join(' ')} failed (${res.status}):\n${res.stdout}\n${res.stderr}`);
    }
    return res;
  }

  shSync('git', ['clone', '-q', '--bare', seedRepo, remote], root);

  let runCounter = 0;
  const totalCost = () =>
    readFileSync(log, 'utf8').trim().split(/\r?\n/).filter(Boolean).reduce((sum, n) => sum + Number(n), 0);

  const countLines = () =>
    readFileSync(log, 'utf8').trim().split(/\r?\n/).filter(Boolean).length;

  function checkout() {
    const dir = join(root, `run-${++runCounter}`);
    shSync('git', ['clone', '-q', '-b', 'main', remote, dir], root);
    symlinkSync(
      join(repoRoot, 'node_modules'),
      join(dir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    writeFileSync(join(dir, '.git', 'info', 'exclude'), '\nnode_modules\n', { flag: 'a' });
    return dir;
  }

  function collectEnv(outPath: string, opts: RunOpts = {}): Record<string, string> {
    return {
      GENRANK_API_KEY: 'fake-test-key',
      FORCE: opts.force === false ? 'false' : 'true',
      GITHUB_REF: 'refs/heads/main',
      GITHUB_OUTPUT: outPath,
      NODE_OPTIONS: `--import=${sharedPreloadUrl}`,
      QA_LOG: log,
      QA_NOW: opts.now ?? '2027-01-05T10:17:00+09:00',
      ...(opts.tz ? { TZ: opts.tz } : {}),
      ...(opts.kill ? { QA_KILL_AT: String(countLines() + opts.kill) } : {}),
      ...(opts.fail ? { QA_FAIL: opts.fail } : {}),
      ...(opts.extraEnv ?? {}),
    };
  }

  async function collect(dir: string, opts: RunOpts = {}) {
    const outPath = `${dir}.out`;
    writeFileSync(outPath, '', 'utf8');
    const p = await sh(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', collectScript], dir, collectEnv(outPath, opts), true);
    const outText = readFileSync(outPath, 'utf8');
    const updated = /updated=(\w+)/.exec(outText)?.[1] ?? '';
    const reserved = /reserved=(\w+)/.exec(outText)?.[1] ?? '';
    return { status: p.status, updated, reserved, output: `${p.stdout}\n${p.stderr}`.trim() };
  }

  async function commit(dir: string, c: { updated: string; reserved: string }) {
    const env: Record<string, string> = { COLLECTED: c.updated };
    if (c.reserved) env.RESERVED = c.reserved;
    const p = await sh(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', commitScript], dir, env, true);
    return { status: p.status, output: `${p.stdout}\n${p.stderr}`.trim() };
  }

  async function run(opts: RunOpts = {}) {
    const before = totalCost();
    const dir = checkout();
    const c = await collect(dir, opts);
    const shouldCommit = !opts.skipCommit && c.reserved !== 'false' && c.status === 0;
    const s = shouldCommit ? await commit(dir, c) : { status: 0, output: 'skipped' };
    return {
      dir,
      collectExit: c.status,
      commitExit: s.status,
      updated: c.updated,
      reserved: c.reserved,
      cost: totalCost() - before,
      collectOutput: c.output,
      commitOutput: s.output,
      remoteUsage: remoteUsage(),
      remoteCommits: remoteCommitCount(),
    };
  }

  function remoteUsage(): Record<string, number> {
    const raw = shSync('git', ['--git-dir', remote, 'show', 'main:data/usage.json'], root).stdout;
    const parsed = JSON.parse(raw) as { weeks: Record<string, { calls: number }> };
    return Object.fromEntries(Object.entries(parsed.weeks).map(([k, v]) => [k, v.calls]));
  }

  function remoteCommitCount(): number {
    return Number(shSync('git', ['--git-dir', remote, 'rev-list', '--count', 'main'], root).stdout.trim());
  }

  return { root, remote, baseEnv, shSync, sh, checkout, collect, commit, run, totalCost, remoteUsage, remoteCommitCount, collectEnv };
}

describe('refresh workflow integration', () => {
  beforeAll(() => {
    sharedRoot = mkdtempSync(join(tmpdir(), 'genrank-wf-seed-'));
    sharedEmptyGitConfig = join(sharedRoot, 'empty.gitconfig');
    writeFileSync(sharedEmptyGitConfig, '', 'utf8');
    sharedPreloadUrl = createPreload(sharedRoot);
    sharedSeed = createSeedRepo(repoRoot, join(sharedRoot, 'seed'), sharedRoot);
  });

  afterEach(() => {
    for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  afterAll(() => {
    if (sharedRoot) rmSync(sharedRoot, { recursive: true, force: true });
  });
  it('configures a fixed concurrency group with cancel-in-progress false', () => {
    expect(workflowText).toMatch(/concurrency:\s*\r?\n\s+group:\s+\S+/);
    expect(workflowText).toMatch(/cancel-in-progress:\s*false/);
  });

  it('W1: skips collection cleanly when weekly cap is reached and continues to build/deploy', async () => {
    const s = createScenario();
    const a = await s.run();
    expect(a.collectExit, a.collectOutput).toBe(0);
    expect(a.commitExit, a.commitOutput).toBe(0);
    expect(a.cost).toBe(48);
    expect(a.remoteUsage).toEqual({ '2027-W01': 48 });

    const commitsBeforeSkip = s.remoteCommitCount();
    const b = await s.run();
    expect(b.collectExit, b.collectOutput).toBe(0);
    expect(b.updated).toBe('false');
    expect(b.cost).toBe(0);
    expect(s.remoteCommitCount()).toBe(commitsBeforeSkip);

    const c = await s.run({ now: '2027-01-12T10:17:00+09:00', force: false });
    expect(c.collectExit, c.collectOutput).toBe(0);
    expect(c.commitExit, c.commitOutput).toBe(0);
    expect(c.cost).toBe(1);
    expect(c.remoteUsage).toEqual({ '2027-W01': 48, '2027-W02': 1 });
  });

  it('W2: restores snapshot and records actual usage when collection fails mid-run', async () => {
    const s = createScenario();
    const a = await s.run({ fail: '/categories/services-logistics-moving/graph' });
    expect(a.collectExit, a.collectOutput).toBe(0);
    expect(a.updated).toBe('false');
    expect(a.commitExit, a.commitOutput).toBe(0);
    expect(a.cost).toBe(3);
    expect(a.remoteUsage).toEqual({ '2027-W01': 3 });
  });

  it.each(['reservation', 'final commit'])('persists a failed backfill attempt in the %s', async (commitStage) => {
    const s = createScenario();
    const dir = s.checkout();
    const args = ['--import', 'tsx', 'scripts/collect-history.ts'];
    const output = `${dir}.out`;
    const env = s.collectEnv(output, { fail: '/categories/services-logistics-moving/history' });
    const first = await s.sh('node', commitStage === 'reservation' ? [...args, '--push-reservation'] : args, dir, env, true);
    expect(first.status, first.stderr).toBe(1);
    expect(s.totalCost()).toBe(1);
    expect(existsSync(join(dir, 'data', 'weekly-history.json'))).toBe(false);
    if (commitStage === 'final commit') {
      const result = await s.commit(dir, { updated: 'false', reserved: 'true' });
      expect(result.status, result.output).toBe(0);
    } else {
      expect(readFileSync(output, 'utf8')).toContain('reserved=true');
    }

    const next = s.checkout();
    const attemptPath = join(next, 'data', 'history-backfill-attempt.json');
    expect(JSON.parse(readFileSync(attemptPath, 'utf8'))).toEqual({
      schemaVersion: 1, attemptedAt: '2027-01-05T01:17:00.000Z',
    });
    await s.sh('node', [...args, '--push-reservation'], next, env);
    expect(s.totalCost()).toBe(1);
  });

  it('W3: keeps reservation on remote if collector is killed with SIGKILL mid-run', async () => {
    const s = createScenario();
    const a = await s.run({ kill: 3 });
    expect(a.remoteUsage).toEqual({ '2027-W01': 60 });

    const b = await s.run();
    expect(b.collectExit, b.collectOutput).toBe(0);
    expect(b.cost).toBe(0);
    expect(b.remoteUsage).toEqual({ '2027-W01': 60 });
  });

  it('W4: blocks a second runner checked out from the same main commit without calling API', async () => {
    const s = createScenario();
    const d1 = s.checkout();
    const d2 = s.checkout();

    const c1 = await s.collect(d1);
    const c2 = await s.collect(d2);
    expect(c1.status, c1.output).toBe(0);
    expect(c2.status).not.toBe(0);

    const k1 = await s.commit(d1, c1);
    expect(k1.status, k1.output).toBe(0);
    // Even if commit is invoked on d2, it must not push or overwrite usage.
    await s.commit(d2, c2);

    expect(s.totalCost()).toBe(48);
    expect(s.remoteUsage()).toEqual({ '2027-W01': 48 });

    const next = await s.run();
    expect(next.cost).toBe(0);
  });

  it('W5: makes zero API calls when reservation push is rejected, then succeeds once push recovers', async () => {
    const s = createScenario();
    const hook = join(s.remote, 'hooks', 'pre-receive');
    writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });

    const d1 = s.checkout();
    const c1 = await s.collect(d1);
    expect(c1.status).not.toBe(0);
    expect(s.totalCost()).toBe(0);
    expect(s.remoteUsage()).toEqual({});

    rmSync(hook);
    const b = await s.run();
    expect(b.collectExit, b.collectOutput).toBe(0);
    expect(b.commitExit, b.commitOutput).toBe(0);
    expect(b.cost).toBe(48);
    expect(s.totalCost()).toBe(48);
    expect(s.remoteUsage()).toEqual({ '2027-W01': 48 });
  });

  it('W5b: preserves remote reservation when final commit push fails so next run cannot exceed cap', async () => {
    const s = createScenario();
    const marker = join(s.root, 'allow-first-push');
    writeFileSync(marker, '1', 'utf8');
    const hook = join(s.remote, 'hooks', 'pre-receive');
    // Allow first push (reservation), reject second push (final commit).
    writeFileSync(
      hook,
      `#!/bin/sh\nif [ -f "${marker.replace(/\\/g, '/')}" ]; then rm -f "${marker.replace(/\\/g, '/')}"; exit 0; fi\nexit 1\n`,
      { mode: 0o755 },
    );

    const a = await s.run();
    expect(a.collectExit, a.collectOutput).toBe(0);
    expect(a.commitExit).not.toBe(0);
    expect(a.cost).toBe(48);
    expect(s.remoteUsage()).toEqual({ '2027-W01': 60 });

    rmSync(hook);
    const b = await s.run();
    expect(b.collectExit, b.collectOutput).toBe(0);
    expect(b.cost).toBe(0);
    expect(s.totalCost()).toBe(48);
  });

  it('fails workflow explicitly with zero API calls when usage.json is missing, corrupt, or in the future', async () => {
    const s = createScenario();
    const cases: Array<{ label: string; mutate: (dir: string) => void }> = [
      { label: 'missing', mutate: (d) => rmSync(join(d, 'data', 'usage.json')) },
      { label: 'corrupt', mutate: (d) => writeFileSync(join(d, 'data', 'usage.json'), '{bad', 'utf8') },
      {
        label: 'future',
        mutate: (d) => writeFileSync(
          join(d, 'data', 'usage.json'),
          JSON.stringify({ weeks: { '2027-W05': { calls: 1, runs: 1, updatedAt: '2027-02-02T01:00:00.000Z' } } }),
          'utf8',
        ),
      },
    ];
    for (const tc of cases) {
      const commitsBefore = s.remoteCommitCount();
      const d = s.checkout();
      tc.mutate(d);
      const c = await s.collect(d);
      expect(c.status, tc.label).not.toBe(0);
      expect(c.reserved, tc.label).toBe('false');
      // Even if commit is invoked, it must not push invalid usage.
      await s.commit(d, c);
      expect(s.remoteCommitCount(), tc.label).toBe(commitsBefore);
      expect(s.totalCost(), tc.label).toBe(0);
    }
  });

  it('W6: allows only one of two OS processes in the same checkout to collect', async () => {
    const s = createScenario();
    const d = s.checkout();
    const spawnOne = (idx: number) => new Promise<{ code: number | null; out: string }>((resolve) => {
      const outPath = `${d}.out.${idx}`;
      writeFileSync(outPath, '', 'utf8');
      const child = spawn(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', collectScript], {
        cwd: d,
        env: { ...s.baseEnv, ...s.collectEnv(outPath) },
      });
      let out = '';
      child.stdout.on('data', (chunk) => { out += String(chunk); });
      child.stderr.on('data', (chunk) => { out += String(chunk); });
      child.on('close', (code) => resolve({ code, out }));
    });

    const [r1, r2] = await Promise.all([spawnOne(1), spawnOne(2)]);
    const codes = [r1.code, r2.code].sort();
    expect(codes[0]).toBe(0);
    expect(codes[1]).not.toBe(0);
    expect(s.totalCost()).toBe(48);
  });

  it('uses KST ISO week consistently regardless of host TZ', async () => {
    const s = createScenario();
    const checks: Array<[string, string, number]> = [
      ['Asia/Seoul', '2027-01-03T14:59:59Z', 48],
      ['UTC', '2027-01-03T14:59:59Z', 0],
      ['America/Los_Angeles', '2027-01-03T14:59:59Z', 0],
      ['UTC', '2027-01-03T15:00:00Z', 48],
      ['Asia/Seoul', '2027-01-04T00:00:00Z', 0],
      ['America/Los_Angeles', '2027-01-04T01:00:00Z', 0],
    ];
    for (const [tz, now, expectedCost] of checks) {
      const r = await s.run({ tz, now });
      expect(r.collectExit, `${tz} ${now}`).toBe(0);
      expect(r.cost, `${tz} ${now}`).toBe(expectedCost);
    }
    expect(s.remoteUsage()).toEqual({ '2026-W53': 48, '2027-W01': 48 });
  });

  it('seeds workflow tests with a clean temporary ledger even when the source repo has recorded usage', async () => {
    const work = mkdtempSync(join(tmpdir(), 'genrank-wf-dirty-'));
    tempRoots.push(work);
    const dirtySource = join(work, 'dirty-source');
    const env = seedEnv(work);
    const git = (args: string[], cwd: string) => {
      const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
      if (res.status !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
      return res;
    };
    git(['clone', '-q', '--no-hardlinks', sharedSeed, dirtySource], work);
    writeFileSync(
      join(dirtySource, 'data', 'usage.json'),
      JSON.stringify({ weeks: { '2027-W01': { calls: 48, runs: 1, updatedAt: '2027-01-05T01:17:00.000Z' } } }, null, 2) + '\n',
      'utf8',
    );
    git(['add', 'data/usage.json'], dirtySource);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'record usage'], dirtySource);

    const cleanSeed = createSeedRepo(dirtySource, join(work, 'clean-seed'), work);
    expect(JSON.parse(readFileSync(join(cleanSeed, 'data', 'usage.json'), 'utf8'))).toEqual({ weeks: {} });
    expect(JSON.parse(git(['show', 'HEAD:data/usage.json'], cleanSeed).stdout)).toEqual({ weeks: {} });

    const s = createScenario(cleanSeed);
    const a = await s.run();
    expect(a.collectExit, a.collectOutput).toBe(0);
    expect(a.commitExit, a.commitOutput).toBe(0);
    expect(a.cost).toBe(48);
    expect(a.remoteUsage).toEqual({ '2027-W01': 48 });
  });

  it('runs test before collect and continues through build and deploy conditions when weekly cap is reached', async () => {
    const testIdx = workflowText.indexOf('- run: npm test');
    const collectIdx = workflowText.indexOf('id: collect');
    const commitIdx = workflowText.indexOf('- name: Commit snapshot and usage');
    const buildIdx = workflowText.indexOf('- run: npm run build');
    const secretsIdx = workflowText.indexOf('- run: npm run check:secrets');
    const uploadIdx = workflowText.indexOf('actions/upload-pages-artifact@v3');
    const deploySection = workflowText.slice(workflowText.indexOf('\n  deploy:'));

    expect(testIdx).toBeGreaterThan(-1);
    expect(testIdx).toBeLessThan(collectIdx);
    expect(collectIdx).toBeLessThan(commitIdx);
    expect(commitIdx).toBeLessThan(buildIdx);
    expect(buildIdx).toBeLessThan(secretsIdx);
    expect(secretsIdx).toBeLessThan(uploadIdx);
    expect(deploySection).toMatch(/needs:\s*build/);
    expect(deploySection).not.toMatch(/^\s*if:/m);

    const s = createScenario();
    const first = await s.run();
    expect(first.collectExit, first.collectOutput).toBe(0);
    expect(first.commitExit, first.commitOutput).toBe(0);
    expect(s.remoteUsage()).toEqual({ '2027-W01': 48 });

    // Next weekly run checks out main with usage already recorded on disk.
    const d2 = s.checkout();
    expect(JSON.parse(readFileSync(join(d2, 'data', 'usage.json'), 'utf8')).weeks['2027-W01'].calls).toBe(48);

    // Confirm test seed derived from a usage-recorded repo still gets an isolated empty ledger.
    const seededFromRecorded = createSeedRepo(d2, join(s.root, 'seed-from-recorded'), s.root);
    expect(JSON.parse(readFileSync(join(seededFromRecorded, 'data', 'usage.json'), 'utf8'))).toEqual({ weeks: {} });

    const skipped = await s.collect(d2, { force: false });
    expect(skipped.status, skipped.output).toBe(0);
    expect(skipped.updated).toBe('false');
    expect(skipped.reserved).toBe('false');
    expect(s.totalCost()).toBe(48);

    // Commit step condition (steps.collect.outputs.reserved == 'true') is false; build and secret check still succeed.
    const build = await s.sh(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', 'npm run build'], d2, {}, true);
    expect(build.status, `${build.stdout}\n${build.stderr}`).toBe(0);
    expect(existsSync(join(d2, 'dist', 'index.html'))).toBe(true);

    const secrets = await s.sh(BASH, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', 'npm run check:secrets'], d2, {}, true);
    expect(secrets.status, `${secrets.stdout}\n${secrets.stderr}`).toBe(0);
  });

  it('blocks a second runner deterministically when both reserve at the exact same commit timestamp', async () => {
    const fixedDate = '2027-01-05T10:17:00+09:00';
    const s = createScenario();
    const d1 = s.checkout();
    const d2 = s.checkout();

    const c1 = await s.collect(d1, {
      extraEnv: { GIT_AUTHOR_DATE: fixedDate, GIT_COMMITTER_DATE: fixedDate },
    });
    const c2 = await s.collect(d2, {
      extraEnv: { GIT_AUTHOR_DATE: fixedDate, GIT_COMMITTER_DATE: fixedDate },
    });

    expect(c1.status, c1.output).toBe(0);
    expect(c2.status, c2.output).toBe(43);
    expect(c2.reserved).toBe('false');
    expect(s.totalCost()).toBe(48);

    const k1 = await s.commit(d1, c1);
    expect(k1.status, k1.output).toBe(0);
    expect(s.remoteUsage()).toEqual({ '2027-W01': 48 });

    // Also verify GitHub Actions run ID + attempt uniqueness under identical timestamps.
    const sGh = createScenario();
    const g1 = sGh.checkout();
    const g2 = sGh.checkout();
    const r1 = await sGh.collect(g1, {
      extraEnv: {
        GIT_AUTHOR_DATE: fixedDate,
        GIT_COMMITTER_DATE: fixedDate,
        GITHUB_RUN_ID: '987654321',
        GITHUB_RUN_ATTEMPT: '1',
      },
    });
    const r2 = await sGh.collect(g2, {
      extraEnv: {
        GIT_AUTHOR_DATE: fixedDate,
        GIT_COMMITTER_DATE: fixedDate,
        GITHUB_RUN_ID: '987654321',
        GITHUB_RUN_ATTEMPT: '2',
      },
    });
    expect(r1.status, r1.output).toBe(0);
    expect(r2.status, r2.output).toBe(43);
    expect(sGh.totalCost()).toBe(48);
    const msg = sGh.shSync('git', ['log', '-1', '--format=%s'], g1).stdout.trim();
    expect(msg).toContain('987654321');
    expect(msg).toContain('1');
  });

  it('aborts with zero API calls when remote SHA verification mismatches or fails after push', async () => {
    // Case 1: remote ref does not match our pushed reservation SHA.
    const sMismatch = createScenario();
    const mismatchHook = join(sMismatch.remote, 'hooks', 'post-receive');
    writeFileSync(
      mismatchHook,
      '#!/bin/sh\nwhile read oldrev newrev ref; do git update-ref "$ref" "$oldrev"; done\n',
      { mode: 0o755 },
    );
    const d1 = sMismatch.checkout();
    const c1 = await sMismatch.collect(d1);
    expect(c1.status, c1.output).toBe(43);
    expect(c1.reserved).toBe('false');
    expect(sMismatch.totalCost()).toBe(0);
    expect(sMismatch.remoteUsage()).toEqual({});

    // Case 2: remote ref lookup (ls-remote) fails after push.
    const sMissingRef = createScenario();
    const missingHook = join(sMissingRef.remote, 'hooks', 'post-receive');
    writeFileSync(
      missingHook,
      '#!/bin/sh\nwhile read oldrev newrev ref; do git update-ref -d "$ref"; done\n',
      { mode: 0o755 },
    );
    const d2 = sMissingRef.checkout();
    const c2 = await sMissingRef.collect(d2);
    expect(c2.status, c2.output).toBe(43);
    expect(c2.reserved).toBe('false');
    expect(sMissingRef.totalCost()).toBe(0);
  });

  it('creates different reservations for the same run ID and attempt in the same second', async () => {
    const fixedDate = '2027-01-05T10:17:00+09:00';
    const s = createScenario();
    const d1 = s.checkout();
    const d2 = s.checkout();
    const head = (dir: string) => s.shSync('git', ['rev-parse', 'HEAD'], dir).stdout.trim();
    const base = head(d1);
    expect(head(d2)).toBe(base);
    const extraEnv = {
      GIT_AUTHOR_DATE: fixedDate,
      GIT_COMMITTER_DATE: fixedDate,
      GITHUB_RUN_ID: '999',
      GITHUB_RUN_ATTEMPT: '1',
    };

    const first = await s.collect(d1, { extraEnv });
    const firstSha = head(d1);
    const firstCost = s.totalCost();
    const second = await s.collect(d2, { extraEnv });

    expect(first.status, first.output).toBe(0);
    expect(firstCost).toBe(48);
    expect(second.status, second.output).toBe(43);
    expect(second.reserved).toBe('false');
    expect(s.totalCost() - firstCost).toBe(0);
    expect(head(d2)).toBe(base);
    expect(s.shSync('git', ['--git-dir', s.remote, 'rev-parse', 'main'], s.root).stdout.trim()).toBe(firstSha);
    const message = s.shSync('git', ['log', '-1', '--format=%s'], d1).stdout.trim();
    expect(message).toMatch(/Reserve GenRank weekly usage \(run 999-1-[0-9a-f]{24}\)/);
    const losing = s.shSync('git', ['reflog', '--format=%H %gs', 'HEAD'], d2).stdout
      .split(/\r?\n/)
      .find((line) => line.includes('commit') && line.includes('Reserve GenRank weekly usage'));
    expect(losing).toBeDefined();
    const losingSha = losing!.split(' ')[0];
    expect(losingSha).not.toBe(firstSha);
    const losingMessage = s.shSync('git', ['log', '-1', '--format=%s', losingSha], d2).stdout.trim();
    expect(losingMessage).toMatch(/Reserve GenRank weekly usage \(run 999-1-[0-9a-f]{24}\)/);
    expect(losingMessage).not.toBe(message);
  });

  it('aborts with zero API calls when ls-remote hangs after push', async () => {
    const s = createScenario();
    const d = s.checkout();
    const base = s.shSync('git', ['rev-parse', 'HEAD'], d).stdout.trim();
    const hang = join(s.root, 'hang-upload-pack.cjs');
    const marker = join(s.root, 'hang.pid');
    const observed = join(s.root, 'timeout.json');
    const preload = join(s.root, 'short-timeout.mjs');
    writeFileSync(hang, [
      "const fs = require('node:fs');",
      'fs.writeFileSync(' + JSON.stringify(marker) + ', String(process.pid));',
      "// Eventually answer so a missing timeout fails the test instead of hanging the suite.",
      "// The collector preload accelerates setTimeout, so wait synchronously here.",
      "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);",
      "const child = require('node:child_process').spawnSync('git', ['upload-pack', ...process.argv.slice(2)], { stdio: 'inherit' });",
      "process.exit(child.status ?? 1);",
    ].join('\n'), 'utf8');
    writeFileSync(preload, [
      "import childProcess from 'node:child_process';",
      "import fs from 'node:fs';",
      "import { syncBuiltinESMExports } from 'node:module';",
      "const original = childProcess.execFileSync;",
      "childProcess.execFileSync = function (file, args, options) {",
      "  if (file === 'git' && Array.isArray(args) && args[0] === 'ls-remote') {",
      "    const timeout = options && options.timeout;",
      "    fs.writeFileSync(process.env.TEST_TIMEOUT_FILE, JSON.stringify({ timeout: timeout ?? null }));",
      "    if (timeout) options = { ...options, timeout: Math.min(timeout, 1500) };",
      "  }",
      "  return original.call(this, file, args, options);",
      "};",
      "syncBuiltinESMExports();",
    ].join('\n'), 'utf8');
    const quote = (value: string) => '"' + value.replaceAll('\\', '/') + '"';
    s.shSync('git', ['config', 'remote.origin.uploadpack', quote(process.execPath) + ' ' + quote(hang)], d);

    try {
      const out = join(s.root, 'timeout.out');
      const result = await s.sh(
        process.execPath,
        ['--import', pathToFileURL(join(repoRoot, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href, 'scripts/collect.ts', '--push-reservation', '--force'],
        d,
        {
          ...s.collectEnv(out),
          NODE_OPTIONS: '--import=' + sharedPreloadUrl + ' --import=' + pathToFileURL(preload).href,
          TEST_TIMEOUT_FILE: observed,
        },
        true,
      );
      const output = result.stdout + '\n' + result.stderr;
      expect(existsSync(marker), output).toBe(true);
      expect(result.status, output).toBe(43);
      expect(s.totalCost(), output).toBe(0);
      expect(output).toContain('ETIMEDOUT');
      const configured = JSON.parse(readFileSync(observed, 'utf8')) as { timeout: number | null };
      expect(configured.timeout).toBeGreaterThanOrEqual(15_000);
      expect(configured.timeout).toBeLessThanOrEqual(30_000);
      expect(headOf(d)).toBe(base);
      // The unconfirmed reservation remains on the remote and still counts against the cap.
      expect(Object.values(s.remoteUsage())).toEqual([60]);
    } finally {
      if (existsSync(marker)) {
        try { process.kill(Number(readFileSync(marker, 'utf8'))); } catch { /* already exited */ }
      }
    }

    function headOf(dir: string) {
      return s.shSync('git', ['rev-parse', 'HEAD'], dir).stdout.trim();
    }
  });
}, 120_000);
