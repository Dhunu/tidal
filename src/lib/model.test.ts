import { describe, expect, it } from "vitest";
import {
  automationSchema,
  customPeriodSchema,
  isIsoDate,
  periodRuleSchema,
  projectCreateSchema,
  tagCreateSchema,
  taskCreateSchema,
} from "@/lib/model";

describe("isIsoDate", () => {
  it("accepts real calendar dates only", () => {
    expect(isIsoDate("2026-12-12")).toBe(true);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("12-12-2026")).toBe(false);
  });
});

describe("taskCreateSchema", () => {
  it("fills defaults for a minimal ticket", () => {
    const parsed = taskCreateSchema.parse({ title: "x" });
    expect(parsed).toMatchObject({
      status: "todo",
      priority: "medium",
      projectId: null,
      tagIds: [],
    });
    // The server fills missing dates (today, and the end on the start day).
    expect(parsed.startDate).toBeUndefined();
    expect(parsed.endDate).toBeUndefined();
  });

  it("requires a title", () => {
    expect(taskCreateSchema.safeParse({ title: "   " }).success).toBe(false);
  });
});

describe("project and tag schemas", () => {
  it("requires a workspace id that is a uuid", () => {
    expect(
      projectCreateSchema.safeParse({
        name: "p",
        color: "sky",
        workspaceId: "nope",
      }).success,
    ).toBe(false);
    expect(
      projectCreateSchema.safeParse({
        name: "p",
        color: "sky",
        workspaceId: crypto.randomUUID(),
      }).success,
    ).toBe(true);
  });

  it("trims tag names and caps them at 30 characters", () => {
    const ws = crypto.randomUUID();
    expect(
      tagCreateSchema.parse({ workspaceId: ws, name: "  bug  " }).name,
    ).toBe("bug");
    expect(
      tagCreateSchema.safeParse({ workspaceId: ws, name: "x".repeat(31) })
        .success,
    ).toBe(false);
  });
});

describe("automationSchema", () => {
  it("accepts http and https links only", () => {
    expect(
      automationSchema.safeParse({
        status: "done",
        url: "https://example.com/hook",
      }).success,
    ).toBe(true);
    expect(
      automationSchema.safeParse({
        status: "done",
        url: "ftp://example.com/hook",
      }).success,
    ).toBe(false);
  });
});

describe("ticket and period date rules", () => {
  it("refuses a ticket that ends before it starts", () => {
    const bad = taskCreateSchema.safeParse({
      title: "x",
      startDate: "2026-12-10",
      endDate: "2026-12-09",
    });
    expect(bad.success).toBe(false);
    const ok = taskCreateSchema.safeParse({
      title: "x",
      startDate: "2026-12-10",
      endDate: "2026-12-10",
    });
    expect(ok.success).toBe(true);
  });

  it("requires a sprint start date for sprints, and a sprint length in range", () => {
    expect(
      periodRuleSchema.safeParse({
        kind: "sprint",
        sprintDays: 14,
        sprintStart: null,
      }).success,
    ).toBe(false);
    expect(
      periodRuleSchema.safeParse({
        kind: "sprint",
        sprintDays: 14,
        sprintStart: "2026-01-05",
      }).success,
    ).toBe(true);
    expect(
      periodRuleSchema.safeParse({
        kind: "month",
        sprintDays: 14,
        sprintStart: null,
      }).success,
    ).toBe(true);
    expect(
      periodRuleSchema.safeParse({
        kind: "sprint",
        sprintDays: 3,
        sprintStart: "2026-01-05",
      }).success,
    ).toBe(false);
  });

  it("refuses a custom period that ends before it starts", () => {
    expect(
      customPeriodSchema.safeParse({
        name: "Push",
        startDate: "2026-12-20",
        endDate: "2026-12-01",
      }).success,
    ).toBe(false);
    expect(
      customPeriodSchema.safeParse({
        name: "Push",
        startDate: "2026-12-01",
        endDate: "2026-12-20",
      }).success,
    ).toBe(true);
  });
});
