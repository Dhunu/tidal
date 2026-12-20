import { describe, expect, it } from "vitest";
import {
  autoPeriods,
  nextPeriod,
  periodForDate,
  periodOf,
  periodsAround,
  shiftRange,
  validSprintDays,
  type PeriodRule,
} from "./periods";

const month: PeriodRule = { kind: "month", sprintDays: 14, sprintStart: null };
const quarter: PeriodRule = {
  kind: "quarter",
  sprintDays: 14,
  sprintStart: null,
};
const sprint: PeriodRule = {
  kind: "sprint",
  sprintDays: 14,
  sprintStart: "2026-01-05",
};

describe("monthly periods", () => {
  it("cover whole months, February included", () => {
    const [feb] = autoPeriods(month, "2026-02-10", "2026-02-10");
    expect(feb).toEqual({
      id: "m:2026-02",
      name: "Feb 2026",
      startDate: "2026-02-01",
      endDate: "2026-02-28",
      custom: false,
    });
  });

  it("include the leap day in a leap February", () => {
    expect(autoPeriods(month, "2028-02-01", "2028-02-01")[0].endDate).toBe(
      "2028-02-29",
    );
  });

  it("list every month that overlaps the window", () => {
    expect(
      autoPeriods(month, "2026-11-20", "2027-01-03").map((p) => p.name),
    ).toEqual(["Nov 2026", "Dec 2026", "Jan 2027"]);
  });
});

describe("quarterly periods", () => {
  it("start on the first month of the quarter and end on its last day", () => {
    const [q4] = autoPeriods(quarter, "2026-12-13", "2026-12-13");
    expect(q4).toMatchObject({
      id: "q:2026-Q4",
      name: "Q4 2026",
      startDate: "2026-10-01",
      endDate: "2026-12-31",
    });
  });

  it("cross a year boundary", () => {
    expect(
      autoPeriods(quarter, "2026-12-01", "2027-02-01").map((p) => p.id),
    ).toEqual(["q:2026-Q4", "q:2027-Q1"]);
  });
});

describe("sprints", () => {
  it("count from the anchor, each sprint lasting sprintDays", () => {
    const sprints = autoPeriods(sprint, "2026-01-05", "2026-01-30");
    expect(sprints.map((p) => [p.name, p.startDate, p.endDate])).toEqual([
      ["Sprint 1", "2026-01-05", "2026-01-18"],
      ["Sprint 2", "2026-01-19", "2026-02-01"],
    ]);
  });

  it("include sprints before the anchor, numbered backwards from sprint 1", () => {
    const before = autoPeriods(sprint, "2025-12-25", "2025-12-31");
    expect(before[0]).toMatchObject({
      name: "Sprint 0",
      startDate: "2025-12-22",
      endDate: "2026-01-04",
    });
  });

  it("give no automatic periods until a start date is set", () => {
    expect(
      autoPeriods({ ...sprint, sprintStart: null }, "2026-01-01", "2026-03-01"),
    ).toEqual([]);
  });

  it("accepts only whole sprint lengths in range", () => {
    expect(validSprintDays(14)).toBe(true);
    expect(validSprintDays(6)).toBe(false);
    expect(validSprintDays(61)).toBe(false);
    expect(validSprintDays(10.5)).toBe(false);
  });
});

describe("periodsAround and periodOf", () => {
  it("puts a ticket in the period that holds its start date", () => {
    const periods = periodsAround(month, [], "2026-12-13");
    expect(periodOf("2026-12-31", periods)?.id).toBe("m:2026-12");
    expect(periodOf("2027-01-01", periods)?.id).toBe("m:2027-01");
  });

  it("lists custom periods alongside automatic ones, and the custom one wins on overlap", () => {
    const custom = [
      {
        id: "c1",
        name: "Launch push",
        startDate: "2026-12-20",
        endDate: "2027-01-10",
      },
    ];
    const periods = periodsAround(month, custom, "2026-12-13");
    expect(periods.find((p) => p.id === "c1")?.custom).toBe(true);
    expect(periodOf("2026-12-22", periods)?.id).toBe("c1");
  });

  it("returns null for a date no period covers", () => {
    expect(
      periodOf(
        "2030-01-01",
        periodsAround({ ...sprint, sprintStart: null }, [], "2026-12-13"),
      ),
    ).toBeNull();
  });
});

describe("rollover", () => {
  it("moves to the next period in date order", () => {
    const periods = periodsAround(month, [], "2026-12-13");
    const dec = periods.find((p) => p.id === "m:2026-12")!;
    expect(nextPeriod(dec, periods)?.id).toBe("m:2027-01");
  });
});

describe("periodForDate", () => {
  it("finds the period for any date, far outside the sidebar window too", () => {
    expect(periodForDate(month, [], "2019-07-04")?.id).toBe("m:2019-07");
    expect(periodForDate(sprint, [], "2026-01-20")?.id).toBe("s:2026-01-19");
  });

  it("is null for sprints before a sprint start is set", () => {
    expect(
      periodForDate({ ...sprint, sprintStart: null }, [], "2026-01-20"),
    ).toBeNull();
  });
});

describe("shiftRange", () => {
  it("keeps the length of the ticket when it moves", () => {
    expect(shiftRange("2026-12-28", "2026-12-31", "2027-01-01")).toEqual({
      startDate: "2027-01-01",
      endDate: "2027-01-04",
    });
    expect(shiftRange("2026-12-10", "2026-12-10", "2027-01-01")).toEqual({
      startDate: "2027-01-01",
      endDate: "2027-01-01",
    });
  });
});
