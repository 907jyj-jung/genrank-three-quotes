import { appendFile, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { BUDGET_EXIT_CODE, CALL_PLAN, LEDGER_EXIT_CODE, MAX_PLANNED_CALLS, WEEKLY_CAP, isoWeek, monthlyBudget } from '../src/lib/budget';
import { acquireUsageLock, readUsageFile, UsageLedgerError, usedIn, withUsage } from './usage';
import { reserveUsageCommitAndPush } from './git-usage';
import { atomicWrite, preservePreviousSnapshot, pruneHistory } from './history';
import { snapshotSchema, type Snapshot } from '../src/lib/schema';
import {
  detailSchema, graphSchema, questionsSchema, regionsSchema, resultsSchema, runsSchema,
  type EntityDetail, type QuestionResult,
} from './api-data';
import { activeNationalQuestions, buildSnapshot, CATEGORY, detailCandidates, publishedRegions, validateSnapshot } from './build-snapshot';
import { BudgetExceededError, createGenRankClient, GenRankError, type GenRankClient } from './genrank';
import { containsSecret, redact } from './secret-patterns.mjs';

export { buildSnapshot } from './build-snapshot';

const dataPath = fileURLToPath(new URL('../data/snapshot.json', import.meta.url));
const fixturesPath = fileURLToPath(new URL('../fixtures/', import.meta.url));

type Options = {
  apiKey?: string;
  fixtureMode?: boolean;
  force?: boolean;
  snapshotPath?: string;
  fixturePath?: string;
  usagePath?: string;
  historyDir?: string;
  client?: GenRankClient;
  now?: () => Date;
  report?: (message: string) => void | Promise<void>;
  onReserve?: (info: { usagePath: string; week: string; reservedCalls: number }) => void | Promise<void>;
};

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function readPrevious(path: string) {
  try {
    return snapshotSchema.parse(await readJson(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function get<T>(
  client: GenRankClient,
  schema: z.ZodType<T>,
  path: string,
  params?: Record<string, string | number>,
): Promise<T> {
  const response = await client.request(path, params);
  if (response.status !== 'ok') throw new Error('수집에 필요한 응답을 받지 못했습니다.');
  return schema.parse(response.data);
}

async function getResults(client: GenRankClient, slugs: string[]) {
  const results: QuestionResult[] = [];
  for (let offset = 0; offset < slugs.length; offset += 50) {
    const batch = slugs.slice(offset, offset + 50);
    const payload = await get(client, resultsSchema, '/questions/results', { slugs: batch.join(',') });
    const requested = new Set(batch);
    results.push(...payload.results.filter(({ question }) => requested.has(question.slug)));
  }
  return results;
}

function keepExisting(previous: Snapshot | undefined, week: string, mode: Snapshot['mode']) {
  return previous && (previous.weekStart > week ||
    (mode === 'fixture' && previous.mode === 'live' && previous.weekStart === week));
}

export async function collectSnapshot({
  apiKey,
  fixtureMode = false,
  force = false,
  snapshotPath = dataPath,
  fixturePath = fixturesPath,
  usagePath = join(dirname(snapshotPath), 'usage.json'),
  historyDir,
  client: suppliedClient,
  now = () => new Date(),
  report = () => {},
  onReserve,
}: Options = {}) {
  const mode = apiKey && !fixtureMode ? 'live' : 'fixture';
  const live = mode === 'live' && apiKey ? apiKey : undefined;
  const reportSafe = (message: string) => report(redact(message, apiKey));
  let status = '수집 실패';
  let client: GenRankClient | undefined;
  let releaseLock: (() => Promise<void>) | undefined;
  let observedWeek: string | undefined;
  let observedUsed = 0;
  let ledger: { week: string; before: Awaited<ReturnType<typeof readUsageFile>>['usage']; started: Date } | undefined;
  try {
    let preflight: {
      started: Date;
      week: string;
      before: Awaited<ReturnType<typeof readUsageFile>>['usage'];
      beforeRaw: string;
      remaining: number;
    } | undefined;
    if (live) {
      releaseLock = await acquireUsageLock(usagePath);
      const started = now();
      const week = isoWeek(started);
      observedWeek = week;
      const { usage: before, raw: beforeRaw } = await readUsageFile(usagePath, week);
      observedUsed = usedIn(before, week);
      const remaining = WEEKLY_CAP - observedUsed;
      if (remaining < MAX_PLANNED_CALLS) throw new BudgetExceededError();
      preflight = { started, week, before, beforeRaw, remaining };
    }
    const previous = await readPrevious(snapshotPath);
    if (live && preflight) {
      const { started, week, before, beforeRaw, remaining } = preflight;
      client = suppliedClient ?? createGenRankClient({ apiKey: live, cap: remaining });
      // Reserve the rest of the week up front so a killed run cannot lose its count.
      await atomicWrite(usagePath, withUsage(before, week, remaining, started, true));
      try {
        await onReserve?.({ usagePath, week, reservedCalls: remaining });
      } catch (error) {
        await atomicWrite(usagePath, beforeRaw);
        if (error instanceof UsageLedgerError) throw error;
        throw new UsageLedgerError('RESERVE_FAILED', '예약 사용량을 기록하지 못해 수집을 중단했습니다.', { cause: error });
      }
      ledger = { week, before, started };
    }
    let built: ReturnType<typeof buildSnapshot>;

    if (!client) {
      const [questionPayload, regionPayload, graphPayload, nationalPayload, regionalPayload] = await Promise.all([
        readJson(join(fixturePath, 'questions.json')).then(questionsSchema.parse),
        readJson(join(fixturePath, 'regions.json')).then(regionsSchema.parse),
        readJson(join(fixturePath, 'graph.json')).then(graphSchema.parse),
        readJson(join(fixturePath, 'results-national.json')).then(resultsSchema.parse),
        readJson(join(fixturePath, 'results-regional.json')).then(resultsSchema.parse),
      ]);
      const weekStart = nationalPayload.meta.week_start;
      if (!weekStart) throw new Error('픽스처 측정 주가 없습니다.');
      if (keepExisting(previous, weekStart, mode)) {
        status = '기존 스냅샷 유지';
        return { status: 'unchanged', snapshot: previous } as const;
      }
      built = buildSnapshot({
        mode, weekStart, fetchedAt: nationalPayload.meta.generated_at,
        questions: questionPayload.questions, regions: regionPayload, graph: graphPayload,
        results: [...nationalPayload.results, ...regionalPayload.results],
      });
    } else {
      const { runs } = await get(client, runsSchema, '/runs', { scope: 'national', weeks: 2 });
      const weekStart = runs.filter(({ status }) => status === 'completed').map(({ week_start }) => week_start).sort().at(-1);
      if (!weekStart) throw new Error('완료된 전국 측정 주를 찾지 못했습니다.');
      if (keepExisting(previous, weekStart, mode) || (!force && previous?.mode === 'live' && previous.weekStart === weekStart)) {
        status = '기존 스냅샷 유지';
        return { status: 'unchanged', snapshot: previous } as const;
      }
      const { questions } = await get(client, questionsSchema, `/categories/${CATEGORY}/questions`, { limit: 200 });
      const graph = await get(client, graphSchema, `/categories/${CATEGORY}/graph`, { nodes: 100, min_answers: 1, domains: 1 });
      const regions = await get(client, regionsSchema, '/regions');
      const { slugs } = activeNationalQuestions(questions);
      const national = await getResults(client, slugs);
      const regionalLimit = Math.max(0, Math.min(CALL_PLAN.regionalResults, client.remaining - CALL_PLAN.maxDetails));
      const regionalSlugs = publishedRegions(regions).slice(0, regionalLimit).map(({ questionSlug }) => questionSlug);
      const regional = await getResults(client, regionalSlugs);
      const input: Parameters<typeof buildSnapshot>[0] = {
        mode, weekStart, fetchedAt: now().toISOString(), questions, regions, graph, results: [...national, ...regional], previous,
      };
      const initial = buildSnapshot(input);
      validateSnapshot(initial.snapshot);

      const details = new Map<string, EntityDetail>();
      const redirects = new Map<string, string>();
      const gone = new Set<string>();
      const candidates = detailCandidates(initial.snapshot);
      const newDetails = candidates.filter((id) => !initial.snapshot.entities[id].detailsAt).slice(0, CALL_PLAN.targetDetails);
      const dueDetails = candidates.filter((id) => initial.snapshot.entities[id].detailsAt).slice(0, CALL_PLAN.maxDetails - newDetails.length);
      for (const id of [...newDetails, ...dueDetails]) {
        const response = await client.request(`/entities/${encodeURIComponent(id)}`);
        if (response.status === 'redirect') {
          redirects.set(id, response.redirectedTo);
        } else if (response.status === 'gone') {
          gone.add(id);
        } else if (response.status === 'ok') {
          const { entity } = detailSchema.parse(response.data);
          if (entity.id !== id) throw new Error('업체 상세 ID가 요청과 일치하지 않습니다.');
          details.set(id, entity);
        }
      }
      built = buildSnapshot({ ...input, details, redirects, gone });
    }

    const { snapshot, unknownQuestions, unreviewed } = built;
    validateSnapshot(snapshot);
    const serialized = JSON.stringify(snapshot, null, 2) + '\n';
    if (containsSecret(serialized, apiKey)) throw new Error('스냅샷에 비밀 값으로 보이는 문자열이 있습니다.');
    const current = await readPrevious(snapshotPath);
    if (keepExisting(current, snapshot.weekStart, mode)) {
      status = '기존 스냅샷 유지';
      return { status: 'unchanged', snapshot: current } as const;
    }
    const archive = historyDir ?? join(dirname(snapshotPath), 'history');
    const historyEnabled = mode === 'live' || historyDir !== undefined;
    if (historyEnabled) {
      await preservePreviousSnapshot({ previous: current, nextWeekStart: snapshot.weekStart, historyDir: archive });
    }
    await atomicWrite(snapshotPath, serialized);
    if (historyEnabled) await pruneHistory(archive);
    status = `${snapshot.weekStart} 주 스냅샷 생성 · 국내 ${snapshot.conditions.length} · 지역 ${snapshot.regions.length} · 업체 ${Object.keys(snapshot.entities).length}`;
    if (unknownQuestions.length) await reportSafe(`매핑되지 않은 활성 질문 · ${unknownQuestions.map((slug) => JSON.stringify(slug)).join(', ')}`);
    if (unreviewed.length) await reportSafe(`검토하지 않은 업체(unreviewed) ${unreviewed.length}곳을 후보에서 뺐습니다\n${unreviewed.map(([id, name]) => `    ${id} ${JSON.stringify(name)}`).join('\n')}`);
    return { status: 'written', snapshot } as const;
  } catch (error) {
    if (error instanceof BudgetExceededError) status = '주간 호출 예산 초과';
    else if (error instanceof UsageLedgerError) status = `사용량 장부 중단 (${error.code})`;
    throw error;
  } finally {
    let weekly = observedUsed;
    try {
      if (ledger && client) {
        const finished = now();
        const stamp = isoWeek(finished) === ledger.week ? finished : ledger.started;
        weekly = usedIn(ledger.before, ledger.week) + client.used;
        await atomicWrite(usagePath, withUsage(ledger.before, ledger.week, client.used, stamp, true));
      }
    } finally {
      await releaseLock?.();
    }
    const monthly = monthlyBudget();
    await reportSafe(`${status} · ${mode} · 이번 실행 ${client?.used ?? 0}건 · 주간 누적 ${observedWeek ?? '-'} ${weekly}/${WEEKLY_CAP}건 · 월평균 상한 ${monthly.estimated}건 · 5주 상한 ${monthly.fiveWeeks}건`);
  }
}

export async function runCli(snapshotPath = dataPath) {
  const apiKey = process.env.GENRANK_API_KEY?.trim() || undefined;
  const summary = process.env.GITHUB_STEP_SUMMARY;
  const args = new Set(process.argv.slice(2));
  const pushReservation = args.has('--push-reservation');
  try {
    await collectSnapshot({
      apiKey,
      snapshotPath,
      fixtureMode: args.has('--fixtures'),
      force: args.has('--force'),
      onReserve: pushReservation
        ? ({ usagePath }) => { reserveUsageCommitAndPush(usagePath); }
        : undefined,
      report: async (message) => {
        console.log(message.split('\n', 1)[0]);
        if (summary) {
          try {
            await appendFile(summary, message + '\n\n', 'utf8');
          } catch {
            console.warn('GitHub 작업 요약을 기록하지 못했습니다.');
          }
        }
      },
    });
  } catch (error) {
    const known = error instanceof BudgetExceededError || error instanceof GenRankError || error instanceof UsageLedgerError;
    console.error(known ? error.message : '스냅샷 수집 또는 데이터 검증에 실패했습니다.');
    process.exitCode = error instanceof BudgetExceededError
      ? BUDGET_EXIT_CODE
      : error instanceof UsageLedgerError
        ? LEDGER_EXIT_CODE
        : 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await runCli();
