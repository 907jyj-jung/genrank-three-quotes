import { z } from 'zod';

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
