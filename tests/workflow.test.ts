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

beforeAll(() => {
  sharedRoot = mkdtempSync(join(tmpdir(), 'genrank-wf-seed-'));
  sharedEmptyGitConfig = join(sharedRoot, 'empty.gitconfig');
  writeFileSync(sharedEmptyGitConfig, '', 'utf8');
  sharedPreloadUrl = createPreload(sharedRoot);
  sharedSeed = join(sharedRoot, 'seed');
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? process.env.Path ?? '',
    HOME: process.env.HOME ?? process.env.USERPROFILE ?? sharedRoot,
    USERPROFILE: process.env.USERPROFILE ?? sharedRoot,
    SystemRoot: process.env.SystemRoot ?? 'C:\\Windows',
    TEMP: process.env.TEMP ?? tmpdir(),
    TMP: process.env.TMP ?? tmpdir(),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: sharedEmptyGitConfig,
  };
  const git = (args: string[], cwd: string, allowFail = false) => {
    const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    if (res.status !== 0 && !allowFail) throw new Error(`git ${args.join(' ')}: ${res.stderr}`);
    return res;
  };
  git(['clone', '-q', '--no-hardlinks', repoRoot, sharedSeed], sharedRoot);
  for (const rel of [
    '.github/workflows/refresh.yml',
    '.gitignore',
    'scripts/collect.ts',
    'scripts/usage.ts',
    'scripts/git-usage.ts',
    'src/lib/budget.ts',
  ]) {
    const srcPath = join(repoRoot, rel);
    if (!existsSync(srcPath)) continue;
    const dstPath = join(sharedSeed, rel);
    mkdirSync(dirname(dstPath), { recursive: true });
    writeFileSync(dstPath, readFileSync(srcPath));
  }
  git(['add', '-A'], sharedSeed);
  if (git(['diff', '--cached', '--quiet'], sharedSeed, true).status !== 0) {
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'seed'], sharedSeed);
  }
});

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

afterAll(() => {
  if (sharedRoot) rmSync(sharedRoot, { recursive: true, force: true });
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

function createScenario() {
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

  shSync('git', ['clone', '-q', '--bare', sharedSeed, remote], root);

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

  return { root, remote, baseEnv, checkout, collect, commit, run, totalCost, remoteUsage, remoteCommitCount, collectEnv };
}

describe('refresh workflow integration', () => {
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
}, 120_000);
