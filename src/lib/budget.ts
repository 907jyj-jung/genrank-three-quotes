export const WEEKLY_CAP = 60;
export const HISTORY_BACKFILL_CALLS = 8;
export const BUDGET_EXIT_CODE = 42;
export const LEDGER_EXIT_CODE = 43;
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

/** 한 번의 수집이 재시도 없이 쓸 수 있는 최대 호출 수. */
export const MAX_PLANNED_CALLS = CALL_PLAN.runs + CALL_PLAN.questions + CALL_PLAN.graph + CALL_PLAN.regions +
  CALL_PLAN.nationalResults + CALL_PLAN.regionalResults + CALL_PLAN.maxDetails;

const DAY = 86_400_000;
const KST = 9 * 3_600_000;

/** 한국 시간 기준 ISO 주(예: 2026-W53). */
export function isoWeek(date: Date): string {
  const local = new Date(date.getTime() + KST);
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  const thursday = new Date(day + (3 - weekday) * DAY);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

export function isoWeeksInYear(year: number): number {
  // Dec 28 is always in the final ISO week of its year.
  const dec28KstNoon = new Date(Date.UTC(year, 11, 28, 3, 0, 0));
  return Number(isoWeek(dec28KstNoon).slice(-2));
}

export function isValidIsoWeek(value: string): boolean {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (year < 1970 || year > 9999) return false;
  return week >= 1 && week <= isoWeeksInYear(year);
}

export function monthlyBudget(weekly = WEEKLY_CAP) {
  const estimated = weekly * 43 / 10;
  const fiveWeeks = weekly * 5;
  return { estimated, fiveWeeks, withinCap: estimated <= MONTHLY_CAP && fiveWeeks <= MONTHLY_CAP };
}
