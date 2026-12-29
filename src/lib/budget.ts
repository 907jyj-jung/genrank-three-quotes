export const WEEKLY_CAP = 60;
export const BUDGET_EXIT_CODE = 42;
export const MONTHLY_CAP = 400;

export const CALL_PLAN = {
  runs: 1,
  questions: 1,
  graph: 1,
  regions: 1,
  nationalResults: 8,
  regionalResults: 32,
  targetDetails: 4,
  maxDetails: 6,
} as const;

export function monthlyBudget(weekly = WEEKLY_CAP) {
  const estimated = weekly * 43 / 10;
  const fiveWeeks = weekly * 5;
  return { estimated, fiveWeeks, withinCap: estimated <= MONTHLY_CAP && fiveWeeks <= MONTHLY_CAP };
}
