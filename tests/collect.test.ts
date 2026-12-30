import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import conditions from '../data/conditions.json';
import existing from '../data/snapshot.json';
import { questionsSchema } from '../scripts/api-data';
import { activeNationalQuestions, buildSnapshot, detailCandidates, measureQuestion, validateSnapshot } from '../scripts/build-snapshot';
import { collectSnapshot } from '../scripts/collect';
import { createGenRankClient } from '../scripts/genrank';
import { snapshotSchema } from '../src/lib/schema';

import { readFixture as fixture, fixtureInputs as inputs } from './fixture-inputs';

const original = buildSnapshot(await inputs()).snapshot;
const directories: string[] = [];

async function temporaryOutput() {
  const dir = await mkdtemp(join(tmpdir(), 'genrank-test-'));
  directories.push(dir);
  await writeFile(join(dir, 'usage.json'), '{"weeks":{}}\n');
  return { dir, path: join(dir, 'snapshot.json') };
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function clientWith(fetchFn: typeof fetch) {
  let time = 0;
  return createGenRankClient({
    apiKey: 'fake-test-key',
    fetch: fetchFn,
    now: () => time,
    sleep: async (ms) => { time += ms; },
  });
}

describe('snapshot collection', () => {
  it('ships a valid snapshot and matches the fixtures when fixture-generated', () => {
    const shipped = snapshotSchema.parse(existing);
    validateSnapshot(shipped);
    if (shipped.mode === 'fixture') expect(shipped).toEqual(original);
  });

  it('keeps ranking fields out of the committed fixtures', async () => {
    const forbidden = new Set(['rank', 'score', 'mean_rank', 'previous_rank', 'response_text']);
    const find = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.flatMap(find);
      if (!value || typeof value !== 'object') return [];
      return Object.entries(value).flatMap(([key, child]) => [...(forbidden.has(key) ? [key] : []), ...find(child)]);
    };
    for (const name of ['questions', 'regions', 'graph', 'results-national', 'results-regional']) {
      expect(find(await fixture(name)), name).toEqual([]);
    }
  });

  it('removes promotional suffixes from display names', async () => {
    const input = await inputs();
    const region = original.regions[0];
    const [id] = Object.keys(region.mentions);
    const base = '영구크린 테스트점';
    const results = input.results.map((result) => result.question.slug !== region.questionSlug ? result : {
      ...result, entities: result.entities.map((entity) => entity.id === id ? { ...entity, name: `${base} 알쓸신잡` } : entity),
    });
    expect(buildSnapshot({ ...input, results }).snapshot.entities[id]).toMatchObject({ name: `${base} 알쓸신잡`, displayName: base });
  });

  it('filters retired and regional questions and reports unknown active slugs', async () => {
    const { questions } = await inputs();
    const result = activeNationalQuestions([
      ...questions,
      { ...questions[0], slug: 'future-national' },
      { ...questions[0], slug: 'regional', region_id: 'region' },
    ]);
    expect(result.slugs).toHaveLength(8);
    expect(result.slugs).not.toContain('logistics-moving-best-office-moving');
    expect(result.unknown).toEqual(['future-national']);
  });

  it('computes T and M using positive panel models, including max trials across cells', async () => {
    const { results } = await inputs();
    const sample = results.find(({ question }) => question.slug === conditions.domestic[0].slug)!;
    const real = measureQuestion(sample);
    expect(real.trials).toBe(24);
    expect(real.panelSize).toBe(6);
    const model = (model_id: string, weight: number) => ({ model_id, weight });
    const cell = (entity_id: string, model_id: string, trials: number, mentions: number) =>
      ({ entity_id, model_id, trials, mentions });
    const measured = measureQuestion({
      ...sample,
      models: [model('a', 1), model('b', 0.7), model('disabled', 0)],
      cells_4w: { cells: [
        cell('one', 'a', 2, 1), cell('two', 'a', 4, 3), cell('one', 'b', 5, 2),
        cell('two', 'disabled', 10, 10), cell('two', 'off-panel', 8, 5),
      ] },
    });
    expect(measured).toEqual({ trials: 9, panelSize: 2, mentions: new Map([['one', 3], ['two', 3]]) });
  });

  it('preserves region slugs, joins on region_id and uses UUID graph edges', async () => {
    const input = await inputs();
    const data = buildSnapshot(input).snapshot;
    expect(data.regions).toHaveLength(32);
    const suwon = data.regions.find((region) => region.slug === 'gg-suwon')!;
    expect(suwon).toMatchObject({ questionSlug: 'services-logistics-moving--gg-suwon', province: '경기도', trials: 24 });
    expect(data.regions.find(({ slug }) => slug === 'gg-ilsan')).toMatchObject({
      name: '고양시(일산)', question: '일산 이삿짐센터 추천해 줘',
    });
    const invalid = input.results.map((result) => result.question.slug === suwon.questionSlug
      ? { ...result, question: { ...result.question, region_id: null } }
      : result);
    expect(buildSnapshot({ ...input, results: invalid }).snapshot.regions).toHaveLength(31);
    const younggu = '506bfa4e-f0f7-4fd1-ab72-0cce3b40c3a2';
    const tongin = '9c89c317-fc1b-4e58-9c8a-9604a1e079c2';
    expect(data.graph.nodes[younggu]).toBe(77);
    expect(data.graph.edges).toContainEqual([younggu, tongin, 65]);
    expect(data.window).toEqual({ from: '2026-12-06', to: '2026-12-27' });
  });

  it('writes reproducible minimized data from fixtures even if a key is present', async () => {
    const { path } = await temporaryOutput();
    const neverFetch = vi.fn<typeof fetch>();
    const options = { fixtureMode: true, apiKey: 'fake-test-key', snapshotPath: path, client: clientWith(neverFetch) };
    await collectSnapshot(options);
    const first = await readFile(path, 'utf8');
    await collectSnapshot(options);
    expect(await readFile(path, 'utf8')).toBe(first);
    expect(JSON.parse(first)).toEqual(original);
    expect(first).not.toMatch(/"(response_text|score|rank)"\s*:/);
    expect(Buffer.byteLength(first)).toBeLessThan(500_000);
    expect(Object.values(original.entities).every(({ sources }) => sources.length <= 3 &&
      sources.every(({ domain }) => !/(^|\.)genrank\.com$/.test(domain)))).toBe(true);
    expect(Object.values(original.entities).some(({ displayName }) => displayName.endsWith('알쓸신잡'))).toBe(false);
    expect(Object.values(original.entities).some(({ name }) => name === '현대해운')).toBe(false);
    expect(neverFetch).not.toHaveBeenCalled();
  });

  it('preserves a newer snapshot or a live snapshot from the same week', async () => {
    const { path } = await temporaryOutput();
    for (const value of [{ ...original, weekStart: '2027-01-03' }, { ...original, mode: 'live' }]) {
      const content = JSON.stringify(value);
      await writeFile(path, content);
      expect((await collectSnapshot({ snapshotPath: path, force: true })).status).toBe('unchanged');
      expect(await readFile(path, 'utf8')).toBe(content);
    }
  });

  it('only reads the latest completed run for an unchanged live week', async () => {
    const { path } = await temporaryOutput();
    await writeFile(path, JSON.stringify({ ...original, mode: 'live' }));
    const fakeFetch = vi.fn<typeof fetch>(async () => Response.json({ runs: [
      { week_start: '2026-12-20', status: 'completed' },
      { week_start: '2027-01-03', status: 'running' },
      { week_start: original.weekStart, status: 'completed' },
    ] }));
    const result = await collectSnapshot({ snapshotPath: path, apiKey: 'fake-test-key', client: clientWith(fakeFetch) });
    expect(result.status).toBe('unchanged');
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    expect(new URL(String(fakeFetch.mock.calls[0][0])).searchParams.get('scope')).toBe('national');
  });

  it('leaves the previous file on live failure and on insufficient fixture data', async () => {
    const { path, dir } = await temporaryOutput();
    const old = JSON.stringify(original);
    await writeFile(path, old);
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200, headers: { 'X-GenRank-Stale': '1' } }));
    await expect(collectSnapshot({ snapshotPath: path, apiKey: 'fake-test-key', client: clientWith(fakeFetch) })).rejects.toMatchObject({ code: 'STALE' });
    expect(await readFile(path, 'utf8')).toBe(old);
    for (const name of ['questions', 'regions', 'graph', 'results-national', 'results-regional']) {
      const value = await fixture(name);
      const data = name === 'questions' ? { questions: questionsSchema.parse(value).questions.slice(0, 3) } : value;
      await writeFile(join(dir, `${name}.json`), JSON.stringify(data));
    }
    await expect(collectSnapshot({ snapshotPath: path, fixturePath: dir })).rejects.toThrow('국내 조건 5개');
    expect(await readFile(path, 'utf8')).toBe(old);
    expect((await readdir(dir)).some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('applies entity redirects, preserves details, removes gone IDs and permits only web URLs', async () => {
    const input = await inputs();
    const [old, target, gone] = detailCandidates(original);
    const region = input.results.find(({ question }) => question.region_id !== null)!;
    const [child] = Object.keys(original.regions.find(({ questionSlug }) => questionSlug === region.question.slug)!.mentions);
    const childRef = region.entities.find(({ id }) => id === child)!;
    const previous = structuredClone(original);
    previous.entities[old] = { ...previous.entities[old], website: 'https://example.org/', detailsAt: '2026-11-29' };

    const result = buildSnapshot({
      ...input, previous, redirects: new Map([[old, target]]), gone: new Set([gone]),
      details: new Map([[child, { ...childRef, website: 'javascript:alert(0)', parent_entity_id: target }]]),
    }).snapshot;
    expect(result.entities[old]).toBeUndefined();
    expect(result.entities[gone]).toBeUndefined();
    expect(result.entities[target]).toMatchObject({ website: 'https://example.org/', detailsAt: '2026-11-29' });
    expect(result.entities[child]).toMatchObject({
      family: result.entities[target].family, parentEntityId: target, website: null, detailsAt: original.weekStart,
    });
    expect(result.graph.edges.every(([a, b]) => a !== b && a in result.entities && b in result.entities)).toBe(true);
  });

  it('replaces a same-week fixture with the full live plan using fake responses', async () => {
    const { path } = await temporaryOutput();
    await writeFile(path, JSON.stringify({ ...original, mode: 'fixture' }));
    const [q, g, regions, national, regional] = await Promise.all([
      fixture('questions'), fixture('graph'), fixture('regions'), fixture('results-national'), fixture('results-regional'),
    ]);
    const fakeFetch = vi.fn<typeof fetch>(async (request) => {
      const url = new URL(String(request));
      const route = url.pathname.slice('/api/v2'.length);
      if (route === '/runs') return Response.json({ runs: [{ week_start: original.weekStart, status: 'completed' }] });
      if (route === '/regions') return Response.json(regions);
      if (route.endsWith('/questions')) return Response.json(q);
      if (route.endsWith('/graph')) return Response.json(g);
      if (route === '/questions/results') return Response.json(url.searchParams.get('slugs')!.includes('--busan') ? regional : national);
      const id = route.split('/').at(-1)!;
      if (route.startsWith('/entities/') && original.entities[id]) return Response.json({ entity: { id, ...original.entities[id] } });
      throw new Error('Unexpected fake route');
    });
    const client = clientWith(fakeFetch);
    const result = await collectSnapshot({ snapshotPath: path, apiKey: 'fake-test-key', client });
    expect(result.snapshot).toMatchObject({ mode: 'live', weekStart: original.weekStart });
    expect(result.snapshot?.conditions).toHaveLength(7);
    expect(result.snapshot?.regions).toHaveLength(32);
    expect(fakeFetch).toHaveBeenCalledTimes(10);
    expect(client.used).toBe(48);

    const checked = structuredClone(original);
    for (const id of detailCandidates(original).slice(0, 2)) checked.entities[id].detailsAt = '2026-11-29';
    await writeFile(path, JSON.stringify(checked));
    const refreshedClient = clientWith(fakeFetch);
    const refreshed = await collectSnapshot({
      snapshotPath: path, apiKey: 'fake-test-key', client: refreshedClient, force: true,
      now: () => new Date(Date.now() + 8 * 86_400_000),
    });
    expect(refreshedClient.used).toBe(50);
    expect(Object.values(refreshed.snapshot!.entities).filter((entity) => entity.detailsAt === original.weekStart)).toHaveLength(6);
  });
});
