import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readUsage, UsageLedgerError } from './usage';

const BOT_NAME = 'injaej';
const BOT_EMAIL = '261475905+injaej@users.noreply.github.com';

const LS_REMOTE_TIMEOUT_MS = 20_000;

function runGit(args: string[], cwd: string, timeout?: number): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...(timeout !== undefined ? { timeout, killSignal: 'SIGKILL' as const } : {}),
  });
}

function tryGit(args: string[], cwd: string, timeout?: number): { ok: boolean; stdout: string; stderr: string } {
  try {
    return { ok: true, stdout: runGit(args, cwd, timeout), stderr: '' };
  } catch (error) {
    const err = error as { stdout?: string | Buffer; stderr?: string | Buffer; code?: string };
    const stderr = String(err.stderr ?? '');
    return {
      ok: false,
      stdout: String(err.stdout ?? ''),
      stderr: timeout !== undefined && err.code === 'ETIMEDOUT'
        ? `git ${args[0]} timed out after ${timeout} ms (ETIMEDOUT)`
        : stderr,
    };
  }
}

function toGitPath(repoRoot: string, filePath: string): string {
  return relative(repoRoot, resolve(filePath)).replace(/\\/g, '/');
}

function reservationId(): string {
  const nonce = randomBytes(12).toString('hex');
  const runId = process.env.GITHUB_RUN_ID?.trim();
  if (runId) {
    const attempt = process.env.GITHUB_RUN_ATTEMPT?.trim();
    return attempt ? `run ${runId}-${attempt}-${nonce}` : `run ${runId}-${nonce}`;
  }
  return `nonce ${nonce}`;
}

export function reserveUsageCommitAndPush(
  usagePath: string,
  options: { remote?: string; branch?: string; attemptPath?: string } = {},
): void {
  const remote = options.remote ?? 'origin';
  const branch = options.branch ?? 'main';
  const dir = dirname(resolve(usagePath));
  const rootCheck = tryGit(['rev-parse', '--show-toplevel'], dir);
  if (!rootCheck.ok) {
    throw new UsageLedgerError('RESERVE_FAILED', '예약 사용량을 기록할 Git 저장소를 찾지 못했습니다.');
  }
  const repoRoot = rootCheck.stdout.trim();
  const relUsage = toGitPath(repoRoot, usagePath);
  const files = [relUsage];
  if (options.attemptPath) files.push(toGitPath(repoRoot, options.attemptPath));

  const staged = tryGit(['add', '--', ...files], repoRoot);
  if (!staged.ok) {
    throw new UsageLedgerError('RESERVE_FAILED', `사용량 장부 스테이징에 실패했습니다: ${staged.stderr.trim()}`);
  }
  if (tryGit(['diff', '--cached', '--quiet', '--', relUsage], repoRoot).ok) {
    throw new UsageLedgerError('RESERVE_FAILED', '예약 사용량 변경 사항이 없어 push를 중단했습니다.');
  }

  const committed = tryGit(
    ['-c', `user.name=${BOT_NAME}`, '-c', `user.email=${BOT_EMAIL}`, 'commit', '--only', '-m', `Reserve GenRank weekly usage (${reservationId()})`, '--', ...files],
    repoRoot,
  );
  if (!committed.ok) {
    tryGit(['reset', 'HEAD', '--', ...files], repoRoot);
    throw new UsageLedgerError('RESERVE_FAILED', `예약 사용량 커밋에 실패했습니다: ${committed.stderr.trim()}`);
  }

  const headCheck = tryGit(['rev-parse', 'HEAD'], repoRoot);
  if (!headCheck.ok) {
    tryGit(['reset', '--mixed', 'HEAD~1'], repoRoot);
    throw new UsageLedgerError('RESERVE_FAILED', `예약 커밋 해시 확인에 실패했습니다: ${headCheck.stderr.trim()}`);
  }
  const expectedSha = headCheck.stdout.trim();

  // Never force-push or pull --rebase on reservation failure; abort cleanly so other runners' ledgers are never overwritten.
  const pushed = tryGit(['push', remote, `HEAD:${branch}`], repoRoot);
  if (!pushed.ok) {
    tryGit(['reset', '--mixed', 'HEAD~1'], repoRoot);
    throw new UsageLedgerError('RESERVE_FAILED', `예약 사용량 push에 실패했습니다: ${pushed.stderr.trim()}`);
  }

  const ref = `refs/heads/${branch}`;
  const verified = tryGit(['ls-remote', '--exit-code', remote, ref], repoRoot, LS_REMOTE_TIMEOUT_MS);
  const remoteSha = verified.ok
    ? verified.stdout
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/))
      .find((cols) => cols[1] === ref)?.[0] ?? ''
    : '';
  if (!verified.ok || !expectedSha || remoteSha !== expectedSha) {
    tryGit(['reset', '--mixed', 'HEAD~1'], repoRoot);
    throw new UsageLedgerError(
      'RESERVE_FAILED',
      verified.ok
        ? `원격 ${ref} 커밋(${remoteSha || '없음'})이 예약 커밋(${expectedSha})과 일치하지 않습니다.`
        : `원격 ${ref} 커밋 확인에 실패했습니다: ${verified.stderr.trim()}`,
    );
  }
}

export async function commitRefreshAndPush(options: {
  cwd?: string;
  collected?: boolean;
  historyUpdated?: boolean;
  weeklyChangesFailed?: boolean;
  reserved?: string;
  remote?: string;
  branch?: string;
} = {}): Promise<boolean> {
  const cwd = options.cwd ?? process.cwd();
  const weeklyChangesFailed = options.weeklyChangesFailed ?? process.env.WEEKLY_CHANGES_FAILED === 'true';
  const collected = !weeklyChangesFailed && (options.collected ?? process.env.COLLECTED === 'true');
  const historyUpdated = options.historyUpdated ?? process.env.HISTORY_UPDATED === 'true';
  const publishWeeklyChanges = !weeklyChangesFailed && (collected || historyUpdated);
  const reserved = options.reserved ?? process.env.RESERVED;
  const remote = options.remote ?? 'origin';
  const branch = options.branch ?? 'main';

  if (reserved === 'false') return false;

  const repoRoot = runGit(['rev-parse', '--show-toplevel'], cwd).trim();
  if (!collected) {
    if (tryGit(['cat-file', '-e', 'HEAD:data/snapshot.json'], repoRoot).ok) {
      runGit(['checkout', '--', 'data/snapshot.json'], repoRoot);
    }
    if (tryGit(['cat-file', '-e', 'HEAD:src/data/new-facts.json'], repoRoot).ok) {
      runGit(['checkout', '--', 'src/data/new-facts.json'], repoRoot);
    }
  }
  if (!publishWeeklyChanges && tryGit(['cat-file', '-e', 'HEAD:src/data/weekly-changes.json'], repoRoot).ok) {
    runGit(['checkout', '--', 'src/data/weekly-changes.json'], repoRoot);
  }

  const usageFullPath = join(repoRoot, 'data', 'usage.json');
  if (!existsSync(usageFullPath)) {
    if (reserved === 'true') throw new UsageLedgerError('MISSING', '최종 커밋 단계에서 data/usage.json을 찾지 못했습니다.');
    return false;
  }
  try {
    await readUsage(usageFullPath);
  } catch (error) {
    if (reserved === 'true') throw error;
    return false;
  }

  const files = ['data/usage.json'];
  if (collected && existsSync(join(repoRoot, 'data', 'snapshot.json'))) {
    files.push('data/snapshot.json');
    if (existsSync(join(repoRoot, 'src', 'data', 'new-facts.json'))) {
      files.push('src/data/new-facts.json');
    }
  }
  if (publishWeeklyChanges && existsSync(join(repoRoot, 'src', 'data', 'weekly-changes.json'))) {
    files.push('src/data/weekly-changes.json');
  }
  if (publishWeeklyChanges && runGit(['ls-files', '--cached', '--others', '--exclude-standard', '--', 'data/history/'], repoRoot).trim()) {
    files.push('data/history/');
  }
  if (!weeklyChangesFailed && existsSync(join(repoRoot, 'data', 'weekly-diff.json'))) {
    files.push('data/weekly-diff.json');
  }
  for (const file of ['data/weekly-history.json', 'data/history-backfill-attempt.json']) {
    if (existsSync(join(repoRoot, file))) files.push(file);
  }
  runGit(['add', '--', ...files], repoRoot);
  if (tryGit(['diff', '--cached', '--quiet', '--', ...files], repoRoot).ok) {
    return false;
  }

  runGit(
    ['-c', `user.name=${BOT_NAME}`, '-c', `user.email=${BOT_EMAIL}`, 'commit', '--only', '-m', 'Record GenRank usage and refresh snapshot', '--', ...files],
    repoRoot,
  );

  for (let attempt = 1; attempt <= 3; attempt++) {
    const pushed = tryGit(['push', remote, `HEAD:${branch}`], repoRoot);
    if (pushed.ok) return true;
    const rebased = tryGit(['pull', '--rebase', remote, branch], repoRoot);
    if (!rebased.ok) {
      tryGit(['rebase', '--abort'], repoRoot);
      throw new Error(`Could not rebase before pushing data/usage.json: ${rebased.stderr.trim()}`);
    }
  }
  throw new Error('Could not save data/usage.json');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const command = process.argv[2];
  if (command === 'commit') {
    await commitRefreshAndPush();
  } else {
    console.error(`Unknown command: ${command ?? ''}`);
    process.exitCode = 1;
  }
}
