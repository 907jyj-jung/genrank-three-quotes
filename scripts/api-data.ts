import { z } from 'zod';

const count = z.number().int().nonnegative();
const nullableText = z.string().nullish();

export const questionSchema = z.object({
  slug: z.string(),
  text: z.string(),
  status: z.string(),
  region_id: z.string().nullable(),
});

export const questionsSchema = z.object({ questions: z.array(questionSchema) });
export const runsSchema = z.object({
  runs: z.array(z.object({ week_start: z.iso.date(), status: z.string() })),
});
export const regionsSchema = z.object({
  regions: z.array(z.object({
    id: z.string(),
    slug: z.string(),
    level: z.string(),
    parent_id: z.string().nullable(),
    name_ko: z.string(),
    leaves: z.array(z.object({
      key: z.string(),
      published: z.boolean(),
      weeks_measured: count,
    })).nullish(),
  })),
});
export const graphSchema = z.object({
  window: z.object({ from_week: z.iso.date(), to_week: z.iso.date() }),
  nodes: z.array(z.object({ id: z.guid(), answers: count })),
  edges: z.array(z.object({ a: z.guid(), b: z.guid(), answers: count })),
});

const entityRef = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
});
const entityDetail = entityRef.extend({
  parent_entity_id: nullableText,
  website: nullableText,
  description: nullableText,
});
export const detailSchema = z.object({ entity: entityDetail });

const resultSchema = z.object({
  question: questionSchema,
  week_start: z.iso.date(),
  methodology_version: z.string(),
  models: z.array(z.object({ model_id: z.string(), weight: z.number() })),
  cells_4w: z.object({
    cells: z.array(z.object({
      entity_id: z.string(),
      model_id: z.string(),
      trials: count,
      mentions: count,
    })),
  }),
  entities: z.array(entityDetail),
  responses: z.array(z.object({
    model_id: z.string(),
    entities: z.array(z.object({ id: z.string() })),
    citations: z.array(z.object({
      url: z.string(),
      title: nullableText,
    })),
  })),
});

export const resultsSchema = z.object({
  meta: z.object({ generated_at: z.iso.datetime({ offset: true }), week_start: z.iso.date().nullable() }),
  results: z.array(resultSchema),
});

export type Question = z.infer<typeof questionSchema>;
export type QuestionResult = z.infer<typeof resultSchema>;
export type RegionsResponse = z.infer<typeof regionsSchema>;
export type GraphResponse = z.infer<typeof graphSchema>;
export type EntityDetail = z.infer<typeof entityDetail>;
