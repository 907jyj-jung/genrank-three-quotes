import conditions from '../data/conditions.json';
import brands from '../data/brands.json';
import { httpUrl, isCandidateKind, reviewedKindSchema as kindSchema, snapshotSchema, type Snapshot, type SnapshotEntity } from '../src/lib/schema';
import { z } from 'zod';
import type { EntityDetail, GraphResponse, Question, QuestionResult, RegionsResponse } from './api-data';

export const CATEGORY = 'services-logistics-moving';
const ALLOWED_SLUGS = new Set([conditions.overseasSlug, ...conditions.domestic.map(({ slug }) => slug)]);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const note = z.string().trim().min(1).optional();
const hasExcludeReason = (entry: { kind: string; note?: string }) => entry.kind !== 'exclude' || !!entry.note;
const reasonMessage = { message: 'exclude 항목에는 제외 사유(note)가 필요합니다.', path: ['note'] };
export const brandsSchema = z.object({
  byId: z.record(z.string(), z.object({
    id: z.string(), name: z.string(), kind: kindSchema, family: z.string(), displayName: z.string().optional(), note,
  }).refine(hasExcludeReason, reasonMessage)),
  families: z.array(z.object({ family: z.string(), kind: kindSchema, aliases: z.array(z.string()), note })
    .refine(hasExcludeReason, reasonMessage)),
  nameRules: z.array(z.object({ match: z.string(), kind: kindSchema, note }).refine(hasExcludeReason, reasonMessage)),
  displayNameRules: z.array(z.object({ match: z.string(), replace: z.string() })),
});
const classification = brandsSchema.parse(brands);
const nameRules = classification.nameRules.map(({ match, kind }) => ({ match: new RegExp(match, 'iu'), kind }));
const displayRules = classification.displayNameRules.map(({ match, replace }) => ({ match: new RegExp(match, 'iu'), replace }));

const normalizedName = (name: string) => name.normalize('NFKC').replace(/[\s()]/gu, '').toLowerCase();
const compareId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const aliases = classification.families.flatMap(({ aliases, ...family }) =>
  aliases.map((name) => ({ ...family, prefix: normalizedName(name) })))
  .sort((a, b) => b.prefix.length - a.prefix.length || compareId(a.prefix, b.prefix));

export function activeNationalQuestions(questions: Question[]) {
  const active = questions.filter((q) => q.status === 'active' && q.region_id === null);
  const found = new Set(active.map(({ slug }) => slug));
  return {
    slugs: [...ALLOWED_SLUGS].filter((slug) => found.has(slug)),
    unknown: [...found].filter((slug) => !ALLOWED_SLUGS.has(slug)).sort(),
  };
}

export function publishedRegions({ regions }: RegionsResponse) {
  const byId = new Map(regions.map((region) => [region.id, region]));
  return regions.flatMap((region) => {
    const leaf = region.leaves?.find(({ key, published }) => key === CATEGORY && published);
    if (!leaf) return [];
    const parent = region.parent_id === null ? undefined : byId.get(region.parent_id);
    return [{
      id: region.id,
      slug: region.slug,
      name: region.slug === 'gg-ilsan' ? '고양시(일산)' : region.name_ko,
      province: parent?.name_ko ?? region.name_ko,
      weeksMeasured: leaf.weeks_measured,
      questionSlug: `${CATEGORY}--${region.slug}`,
    }];
  }).sort((a, b) => compareId(a.slug, b.slug));
}

type ResolveId = (id: string) => string | undefined;

function eligibleModels(result: QuestionResult) {
  return new Set(result.models.filter(({ weight }) => weight > 0).map(({ model_id }) => model_id));
}

export function measureQuestion(result: QuestionResult, resolve: ResolveId = (id) => id) {
  const models = eligibleModels(result);
  const modelTrials = new Map<string, number>();
  const counts = new Map<string, Map<string, number>>();
  for (const { entity_id, model_id, trials, mentions } of result.cells_4w.cells) {
    if (!models.has(model_id)) continue;
    modelTrials.set(model_id, Math.max(trials, modelTrials.get(model_id) ?? 0));
    if (!mentions || !resolve(entity_id)) continue;
    const byModel = counts.get(entity_id) ?? new Map<string, number>();
    byModel.set(model_id, (byModel.get(model_id) ?? 0) + mentions);
    counts.set(entity_id, byModel);
  }
  const merged = new Map<string, Map<string, number>>();
  for (const [original, byModel] of counts) {
    const id = resolve(original);
    if (!id) continue;
    const canonical = merged.get(id) ?? new Map<string, number>();
    for (const [model, count] of byModel) {
      // A redirected ID and its target can appear in the same answers.
      canonical.set(model, Math.max(count, canonical.get(model) ?? 0));
    }
    merged.set(id, canonical);
  }
  const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
  return {
    trials: sum(modelTrials.values()),
    panelSize: models.size,
    mentions: new Map([...merged].map(([id, byModel]) => [id, sum(byModel.values())])),
  };
}

type BuildInput = {
  mode: Snapshot['mode'];
  weekStart: string;
  fetchedAt: string;
  questions: Question[];
  regions: RegionsResponse;
  graph: GraphResponse;
  results: QuestionResult[];
  previous?: Snapshot;
  details?: ReadonlyMap<string, EntityDetail>;
  redirects?: ReadonlyMap<string, string>;
  gone?: ReadonlySet<string>;
};

function resolveEntity(input: BuildInput, original: string): string | undefined {
  const visited = new Set<string>();
  let id = original;
  while (!visited.has(id) && !input.gone?.has(id)) {
    visited.add(id);
    const next = input.redirects?.get(id);
    if (!next) return id;
    id = next;
  }
  return undefined;
}

function collectSources(results: QuestionResult[], resolve: ResolveId, kept: ReadonlySet<string>) {
  type Source = SnapshotEntity['sources'][number];
  const tallies = new Map<string, Map<string, { source: Source; count: number }>>();
  for (const result of results) {
    const models = eligibleModels(result);
    for (const answer of result.responses) {
      if (!models.has(answer.model_id)) continue;
      const ids = new Set(answer.entities.map(({ id }) => resolve(id)).filter((id): id is string => !!id && kept.has(id)));
      if (!ids.size) continue;
      const citations = new Map<string, Source>();
      for (const citation of answer.citations) {
        const url = httpUrl(citation.url);
        if (!url) continue;
        const domain = new URL(url).hostname.replace(/\.$/, '');
        if (domain === 'genrank.com' || domain.endsWith('.genrank.com')) continue;
        citations.set(url, { url, domain, title: citation.title ?? null });
      }
      for (const id of ids) {
        const tally = tallies.get(id) ?? new Map();
        tallies.set(id, tally);
        for (const [url, source] of citations) {
          const previous = tally.get(url);
          tally.set(url, {
            source: previous?.source.title ? previous.source : source,
            count: (previous?.count ?? 0) + 1,
          });
        }
      }
    }
  }
  return new Map([...tallies].map(([id, tally]) => [
    id, [...tally.values()].sort((a, b) => b.count - a.count || compareId(a.source.url, b.source.url))
      .slice(0, 3).map(({ source }) => source),
  ]));
}

export function buildSnapshot(input: BuildInput) {
  const { weekStart, graph, mode, fetchedAt, details, previous } = input;
  if (graph.window.to_week !== weekStart) throw new Error('완료 주와 그래프 집계 주가 다릅니다.');

  const resolve: ResolveId = (id) => resolveEntity(input, id);
  const { slugs, unknown } = activeNationalQuestions(input.questions);
  const enabled = new Set(slugs);
  const regions = publishedRegions(input.regions);
  const regionsById = new Map(regions.map((region) => [region.id, region]));
  const national = new Map<string, QuestionResult>();
  const regional = new Map<string, QuestionResult>();
  for (const result of input.results) {
    const question = result.question;
    if (question.status !== 'active' || result.week_start !== weekStart) continue;
    if (question.region_id === null) {
      if (enabled.has(question.slug)) national.set(question.slug, result);
    } else {
      if (regionsById.has(question.region_id)) regional.set(question.region_id, result);
    }
  }

  const domestic = conditions.domestic.flatMap((condition) => {
    const result = national.get(condition.slug);
    return result ? [{ condition, result, ...measureQuestion(result, resolve) }] : [];
  });
  const overseasResult = national.get(conditions.overseasSlug);
  const domesticIds = new Set(domestic.flatMap(({ mentions }) => [...mentions.keys()]));
  const overseasIds = new Set(overseasResult ? [...measureQuestion(overseasResult, resolve).mentions.keys()]
    .filter((id) => !domesticIds.has(id)) : []);
  const usedResults = [...national.values(), ...regional.values()];

  const names = new Map<string, { entity: EntityDetail; canonical: boolean }>();
  for (const entity of usedResults.flatMap((result) => result.entities)) {
    const id = resolve(entity.id);
    if (id && !names.get(id)?.canonical) names.set(id, { entity, canonical: id === entity.id });
  }
  const oldDetails = new Map<string, SnapshotEntity>();
  for (const [original, entity] of Object.entries(previous?.entities ?? {})) {
    const id = resolve(original);
    if (!id || !entity.detailsAt) continue;
    const saved = oldDetails.get(id);
    if (!saved?.detailsAt || entity.detailsAt > saved.detailsAt || (entity.detailsAt === saved.detailsAt && original === id)) {
      oldDetails.set(id, entity);
    }
  }

  const unreviewed = new Map<string, string>();
  const classified = new Map<string, SnapshotEntity>();
  function classify(id: string, ancestors = new Set<string>()): SnapshotEntity | undefined {
    const saved = classified.get(id);
    if (saved) return saved;
    if (ancestors.has(id)) return undefined;
    const fresh = details?.get(id);
    const old = oldDetails.get(id);
    const observed = names.get(id)?.entity;
    const name = fresh?.name ?? observed?.name ?? old?.name ?? previous?.entities[id]?.name ?? classification.byId[id]?.name;
    if (!name) return undefined;
    const parent = fresh ? fresh.parent_entity_id : (observed?.parent_entity_id ?? old?.parentEntityId);
    const parentId = parent ? resolve(parent) : undefined;
    const parentEntry = parentId ? classify(parentId, new Set([...ancestors, id])) : undefined;
    const parentClass = parentEntry && parentEntry.kind !== 'unreviewed' ? parentEntry : undefined;
    const explicit = classification.byId[id];
    const fallbackName = displayRules.reduce((display, rule) => display.replace(rule.match, rule.replace), name).trim() || name;
    const normalized = normalizedName(fallbackName);
    const rule = nameRules.find(({ match }) => match.test(name));
    const alias = aliases.find(({ prefix }) => normalized.startsWith(prefix));
    const reviewedKinds: (SnapshotEntity['kind'] | undefined)[] = [
      overseasIds.has(id) ? 'exclude' : undefined, explicit?.kind, rule?.kind, parentClass?.kind, alias?.kind,
    ];
    const kind = reviewedKinds.find((value) => value !== undefined) ?? 'unreviewed';
    if (kind === 'unreviewed') unreviewed.set(id, name);
    const entity: SnapshotEntity = {
      slug: fresh ? fresh.slug : (observed?.slug ?? old?.slug ?? null),
      name,
      displayName: explicit?.displayName ?? fallbackName,
      kind,
      family: parentClass?.family ?? explicit?.family ?? alias?.family ?? (normalized || id),
      website: httpUrl(fresh ? fresh.website : old?.website),
      description: fresh ? fresh.description ?? null : old?.description ?? null,
      detailsAt: fresh ? weekStart : old?.detailsAt ?? null,
      parentEntityId: parentId ?? null,
      sources: [],
    };
    classified.set(id, entity);
    return entity;
  }

  function topMentions(values: Map<string, number>, limit: number, national: boolean) {
    const usable = [...values].filter(([id]) => {
      const entity = classify(id);
      return entity && isCandidateKind(entity.kind);
    });
    const threshold = national && usable.filter(([, count]) => count >= 2).length < 5 ? 1 : 2;
    return Object.fromEntries(usable.filter(([, count]) => count >= threshold)
      .sort(([a, ma], [b, mb]) => mb - ma || compareId(a, b)).slice(0, limit));
  }

  const conditionData = domestic.map(({ condition, result, trials, mentions }) => ({
    ...condition,
    question: result.question.text,
    trials,
    mentions: topMentions(mentions, 20, true),
  }));
  const regionData = regions.flatMap(({ id, ...region }) => {
    const result = regional.get(id);
    if (!result) return [];
    const { trials, mentions } = measureQuestion(result, resolve);
    return [{
      ...region, questionSlug: result.question.slug, question: result.question.text,
      trials, mentions: topMentions(mentions, 8, false),
    }];
  });

  const kept = new Set([...conditionData, ...regionData].flatMap(({ mentions }) => Object.keys(mentions)));
  const sources = collectSources(usedResults, resolve, kept);
  const entities = Object.fromEntries([...kept].sort(compareId).map((id) => [
    id, { ...classify(id)!, sources: sources.get(id) ?? [] },
  ]));
  // Include unknown names even if their mention counts fell outside the published lists.
  for (const id of names.keys()) classify(id);

  const nodes: Snapshot['graph']['nodes'] = {};
  for (const node of graph.nodes) {
    const id = resolve(node.id);
    if (id && kept.has(id)) nodes[id] = Math.max(node.answers, nodes[id] ?? 0);
  }
  const edges = new Map<string, Snapshot['graph']['edges'][number]>();
  for (const edge of graph.edges) {
    const a = resolve(edge.a);
    const b = resolve(edge.b);
    if (!a || !b || a === b || !(a in nodes) || !(b in nodes)) continue;
    const [left, right] = [a, b].sort(compareId);
    const key = `${left}/${right}`;
    edges.set(key, [left, right, Math.max(edge.answers, edges.get(key)?.[2] ?? 0)]);
  }

  const snapshot = snapshotSchema.parse({
    schemaVersion: 1,
    mode,
    weekStart,
    methodologyVersion: domestic[0]?.result.methodology_version,
    fetchedAt,
    window: { from: graph.window.from_week, to: graph.window.to_week },
    panelSize: Math.max(0, ...domestic.map(({ panelSize }) => panelSize)),
    conditions: conditionData,
    entities,
    graph: {
      nodes: Object.fromEntries(Object.entries(nodes).sort(([a], [b]) => compareId(a, b))),
      edges: [...edges.entries()].sort(([a], [b]) => compareId(a, b)).map(([, edge]) => edge),
    },
    regions: regionData,
  });
  return { snapshot, unknownQuestions: unknown, unreviewed: [...unreviewed].sort(([a], [b]) => compareId(a, b)) };
}

export function validateSnapshot(snapshot: Snapshot) {
  const national = new Set(snapshot.conditions.flatMap(({ mentions }) => Object.keys(mentions)));
  if (snapshot.conditions.length < 5 || national.size < 10) {
    throw new Error('국내 조건 5개와 자격 있는 전국 업체 10곳이 필요합니다.');
  }
}

export function detailCandidates(snapshot: Snapshot) {
  const totals = new Map<string, number>();
  for (const { mentions } of [...snapshot.conditions, ...snapshot.regions]) {
    for (const [id, count] of Object.entries(mentions)) totals.set(id, (totals.get(id) ?? 0) + count);
  }
  const week = Date.parse(snapshot.weekStart);
  return [...totals.keys()]
    .filter((id) => {
      const checkedAt = snapshot.entities[id].detailsAt;
      return !checkedAt || week - Date.parse(checkedAt) >= 4 * WEEK_MS;
    })
    .sort((a, b) => {
      const aDate = snapshot.entities[a].detailsAt ?? '';
      const bDate = snapshot.entities[b].detailsAt ?? '';
      return compareId(aDate, bDate) || totals.get(b)! - totals.get(a)! || compareId(a, b);
    });
}
