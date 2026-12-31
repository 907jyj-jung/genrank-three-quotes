import { z } from 'zod';
import type { WeeklyDiff, WeeklyHistorySummary } from './v2-contract';

export const kindSchema = z.enum(['mover', 'platform', 'exclude', 'unreviewed']);
export const reviewedKindSchema = z.enum(['mover', 'platform', 'exclude']);
export const isCandidateKind = (kind: z.infer<typeof kindSchema>) => kind === 'mover' || kind === 'platform';

export function httpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? value.trim()
      : null;
  } catch {
    return null;
  }
}

const webUrl = z.string().refine((value) => httpUrl(value) !== null);
const count = z.number().int().nonnegative();
const mentions = z.record(z.string(), count);

export const entitySchema = z.strictObject({
  slug: z.string().nullable(),
  name: z.string().min(1),
  displayName: z.string().min(1),
  kind: kindSchema,
  family: z.string().min(1),
  website: webUrl.nullable(),
  description: z.string().nullable(),
  detailsAt: z.iso.date().nullable(),
  parentEntityId: z.string().nullable().optional(),
  sources: z.array(z.strictObject({
    url: webUrl,
    domain: z.string(),
    title: z.string().nullable(),
  })).max(3),
});

export const snapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  mode: z.enum(['live', 'fixture']),
  weekStart: z.iso.date(),
  methodologyVersion: z.string().min(1),
  fetchedAt: z.iso.datetime({ offset: true }),
  window: z.strictObject({ from: z.iso.date(), to: z.iso.date() }),
  panelSize: count,
  conditions: z.array(z.strictObject({
    slug: z.string(),
    label: z.string(),
    description: z.string(),
    question: z.string(),
    trials: count,
    mentions,
  })).max(7),
  entities: z.record(z.string(), entitySchema),
  graph: z.strictObject({
    nodes: z.record(z.string(), count),
    edges: z.array(z.tuple([z.string(), z.string(), count])),
  }),
  regions: z.array(z.strictObject({
    slug: z.string(),
    name: z.string(),
    province: z.string(),
    weeksMeasured: count,
    questionSlug: z.string(),
    question: z.string(),
    trials: count,
    mentions,
  })),
});

export type Snapshot = z.infer<typeof snapshotSchema>;
export type SnapshotEntity = z.infer<typeof entitySchema>;

const percent = z.number().min(0).max(100).multipleOf(0.1);
const cardChangeSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['mover', 'platform']),
  previousMentions: count.nullable(),
  currentMentions: count.nullable(),
  trials: count,
});
const selectionDiffFields = {
  added: z.array(cardChangeSchema),
  removed: z.array(cardChangeSchema),
  kept: z.array(cardChangeSchema),
  previousPlatformPct: percent.nullable(),
  currentPlatformPct: percent.nullable(),
  platformPctDelta: z.number().min(-100).max(100).multipleOf(0.1).nullable(),
};
const regionDiffSchema = z.strictObject({ ...selectionDiffFields, regionSlug: z.string() });
const conditionDiffSchema = z.strictObject({
  ...selectionDiffFields,
  conditionSlugs: z.array(z.string()).min(1).max(2),
  mentionSetChurnPct: percent.nullable(),
  byRegion: z.record(z.string(), regionDiffSchema),
});
export const weeklyHistorySummarySchema = z.strictObject({
  weeks: z.array(z.iso.date()),
  source: z.enum(['api-history', 'snapshots']),
  avgChurnByCondition: z.record(z.string(), percent),
  byCondition: z.record(z.string(), z.strictObject({ appearedCount: count, disappearedCount: count })),
}) satisfies z.ZodType<WeeklyHistorySummary>;

const weeklyDiffFields = {
  schemaVersion: z.literal(1),
  currentWeek: z.iso.date(),
  nextRefreshDate: z.iso.date(),
  weeklyHistory: weeklyHistorySummarySchema.nullable(),
};
export const weeklyDiffSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...weeklyDiffFields,
    status: z.literal('empty'),
    previousWeek: z.null(),
    emptyReason: z.literal('no-previous-snapshot'),
    byCondition: z.strictObject({}),
  }),
  z.strictObject({
    ...weeklyDiffFields,
    status: z.literal('compared'),
    previousWeek: z.iso.date(),
    emptyReason: z.null(),
    byCondition: z.record(z.string(), conditionDiffSchema),
  }),
]) satisfies z.ZodType<WeeklyDiff>;
