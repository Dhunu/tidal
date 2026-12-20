// Time periods for the sidebar and the ticket filter. Pure functions only, so the server and the browser agree.
// Dates are YYYY-MM-DD and are handled in UTC, so no time zone shifts a day.

export const PERIOD_KINDS = ["month", "quarter", "sprint"] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
export const PERIOD_KIND_LABEL: Record<PeriodKind, string> = {
  month: "Monthly",
  quarter: "Quarterly",
  sprint: "Sprints",
};
export const SPRINT_DAYS_MIN = 7;
export const SPRINT_DAYS_MAX = 60;

/** How a workspace cuts its time. Sprints count from `sprintStart`, the first day of sprint 1. */
export type PeriodRule = {
  kind: PeriodKind;
  sprintDays: number;
  sprintStart: string | null;
};
/** A stored period typed in by an admin. Automatic periods are computed, not stored. */
export type CustomPeriod = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
};
export type Period = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  custom: boolean;
};

const DAY = 86_400_000;

const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return toIso(toMs(iso) + days * DAY);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toMs(b) - toMs(a)) / DAY);
}

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

function monthEnd(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return toIso(Date.UTC(y, m, 0)); // day 0 of the next month is the last day of this one
}

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The automatic periods that overlap [from, to], in date order. */
export function autoPeriods(
  rule: PeriodRule,
  from: string,
  to: string,
): Period[] {
  const out: Period[] = [];
  if (rule.kind === "month") {
    for (
      let cursor = monthStart(from);
      cursor <= to;
      cursor = addDays(monthEnd(cursor), 1)
    ) {
      const [y, m] = cursor.split("-").map(Number);
      out.push({
        id: `m:${cursor.slice(0, 7)}`,
        name: `${MONTH_NAMES[m - 1]} ${y}`,
        startDate: cursor,
        endDate: monthEnd(cursor),
        custom: false,
      });
    }
  } else if (rule.kind === "quarter") {
    const first =
      Number(from.slice(0, 4)) * 4 +
      Math.floor((Number(from.slice(5, 7)) - 1) / 3);
    const last =
      Number(to.slice(0, 4)) * 4 + Math.floor((Number(to.slice(5, 7)) - 1) / 3);
    for (let q = first; q <= last; q++) {
      const y = Math.floor(q / 4);
      const n = (q % 4) + 1;
      const startDate = `${y}-${String((n - 1) * 3 + 1).padStart(2, "0")}-01`;
      out.push({
        id: `q:${y}-Q${n}`,
        name: `Q${n} ${y}`,
        startDate,
        endDate: monthEnd(`${y}-${String(n * 3).padStart(2, "0")}-01`),
        custom: false,
      });
    }
  } else if (rule.sprintStart) {
    const days = rule.sprintDays;
    const anchor = rule.sprintStart;
    // Sprint k runs from anchor + k·days for `days` days. Find the sprints that touch the window.
    const first = Math.floor(daysBetween(anchor, from) / days);
    const last = Math.floor(daysBetween(anchor, to) / days);
    for (let k = first; k <= last; k++) {
      const startDate = addDays(anchor, k * days);
      out.push({
        id: `s:${startDate}`,
        name: `Sprint ${k + 1}`,
        startDate,
        endDate: addDays(startDate, days - 1),
        custom: false,
      });
    }
  }
  return out;
}

/**
 * Automatic and custom periods for the sidebar: a window around `today`, custom ones included wherever they fall.
 * Sorted by start date. A custom period that overlaps an automatic one is listed too.
 */
export function periodsAround(
  rule: PeriodRule,
  custom: CustomPeriod[],
  today: string,
): Period[] {
  const from = addDays(today, -90);
  const to = addDays(today, 180);
  const auto = autoPeriods(rule, from, to);
  const extra: Period[] = custom.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate,
    endDate: c.endDate,
    custom: true,
  }));
  return [...extra, ...auto].sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) ||
      Number(a.custom) - Number(b.custom),
  );
}

/** The period a ticket sits in: the one whose range holds its start date, a custom period first. Null when none does. */
export function periodOf(startDate: string, periods: Period[]): Period | null {
  const holds = (p: Period) =>
    p.startDate <= startDate && startDate <= p.endDate;
  return (
    periods.find((p) => p.custom && holds(p)) ?? periods.find(holds) ?? null
  );
}

/** The period after `current` in the list, or null when it is the last one. */
export function nextPeriod(current: Period, periods: Period[]): Period | null {
  const sorted = [...periods].sort((a, b) =>
    a.startDate.localeCompare(b.startDate),
  );
  const i = sorted.findIndex((p) => p.id === current.id);
  return i >= 0 && i + 1 < sorted.length ? sorted[i + 1] : null;
}

/** Whether a sprint length is allowed. Monthly and quarterly ignore it. */
export function validSprintDays(days: number): boolean {
  return (
    Number.isInteger(days) && days >= SPRINT_DAYS_MIN && days <= SPRINT_DAYS_MAX
  );
}

/** What a workspace uses until an admin picks otherwise. */
export const DEFAULT_PERIOD_RULE: PeriodRule = {
  kind: "month",
  sprintDays: 14,
  sprintStart: null,
};

/** Today's date in the browser's time zone, as YYYY-MM-DD. */
export function todayIso(): string {
  return new Date().toLocaleDateString("en-CA");
}

/**
 * The period a date falls in, whatever the window on screen: custom periods first, then the automatic one.
 * Used for ticket membership, so old and far-future tickets still sit in a period.
 */
export function periodForDate(
  rule: PeriodRule,
  custom: CustomPeriod[],
  date: string,
): Period | null {
  const customs: Period[] = custom.map((c) => ({
    id: c.id,
    name: c.name,
    startDate: c.startDate,
    endDate: c.endDate,
    custom: true,
  }));
  return periodOf(date, [...customs, ...autoPeriods(rule, date, date)]);
}

/** Moves a ticket's range to start on `toStart` and keeps its length, for rollover. */
export function shiftRange(
  start: string,
  end: string,
  toStart: string,
): { startDate: string; endDate: string } {
  return {
    startDate: toStart,
    endDate: addDays(toStart, daysBetween(start, end)),
  };
}

/** The view key for one period of one workspace: what the sidebar and the filter scope hold. */
export const periodScope = (workspaceId: string, periodId: string) =>
  `period|${workspaceId}|${periodId}`;
/** Undoes periodScope. Null for any other scope ("all", "today"). */
export function parsePeriodScope(
  scope: string,
): { workspaceId: string; periodId: string } | null {
  const [kind, workspaceId, periodId] = scope.split("|");
  return kind === "period" && workspaceId && periodId
    ? { workspaceId, periodId }
    : null;
}
