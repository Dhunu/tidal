import { z } from "zod";
import {
  CUSTOM_ROLE_NAME_MAX,
  PERMISSION_KEYS,
  type PermissionKey,
} from "@/lib/permissions";
import {
  PERIOD_KINDS,
  SPRINT_DAYS_MAX,
  SPRINT_DAYS_MIN,
  type CustomPeriod,
  type PeriodRule,
} from "@/lib/periods";

// Board order, left to right. Keys 1-7 on the board map to these in order.
export const STATUSES = [
  "todo",
  "doing",
  "review",
  "devdone",
  "qa",
  "hold",
  "done",
] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const COLORS = [
  "violet",
  "fuchsia",
  "sky",
  "amber",
  "emerald",
  "rose",
  "cyan",
  "orange",
  "lime",
] as const;

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Color = (typeof COLORS)[number];

export type Org = { id: string; name: string };
/** periodRule decides the sidebar periods: months, quarters or sprints. Customs are listed in TrackerState.periods. */
export type Workspace = {
  id: string;
  orgId: string;
  name: string;
  archivedAt: string | null;
  periodRule: PeriodRule;
};
/** Belongs to one workspace. A ticket can carry tags from its own project's workspace only. */
export type Tag = { id: string; workspaceId: string; name: string };
export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  color: Color;
};
export type Task = {
  id: string;
  projectId: string | null;
  title: string;
  notes: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  /** Subtask of this task, or null. One owner per task: two people means two subtasks. */
  parentId: string | null;
  /** The one person responsible, or null. Only admins and members can be assigned. */
  assigneeId: string | null;
  /** Place in its column on the board. Lower sits higher; ties fall back to priority and due date. */
  position: number;
  /** First and last day of the ticket. The period it sits in is the one that holds startDate. */
  startDate: string;
  endDate: string;
  /** Tags on this ticket. Each id is a tag in the ticket's project's workspace. */
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
};
/** A custom role: a name and a checklist of permission keys. The server adds the prerequisites. */
export const roleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the role a name.")
    .max(
      CUSTOM_ROLE_NAME_MAX,
      `Use ${CUSTOM_ROLE_NAME_MAX} characters or fewer.`,
    ),
  permissions: z.array(z.enum(PERMISSION_KEYS)).max(PERMISSION_KEYS.length),
});
export const roleUpdateSchema = roleSchema.partial();

export const teamUpdateSchema = z.object({
  role: z.string().min(1).max(64).optional(),
  workspaceIds: z.array(z.string().min(1).max(64)).max(200).optional(),
});

export type Me = {
  name: string;
  email: string;
  orgId: string;
  orgName: string;
  orgKind: "organisation" | "personal";
  role: string;
  roleName: string;
  permissions: PermissionKey[];
  superAdmin: boolean;
  organisations: { id: string; name: string; role: string }[];
};
export type TrackerState = {
  orgs: Org[];
  /** The people who can be assigned a task: admins and members, by name. */
  people: { id: string; name: string }[];
  workspaces: Workspace[];
  projects: Project[];
  tags: Tag[];
  tasks: Task[];
  /** Custom periods of every workspace, typed in by an admin. */
  periods: (CustomPeriod & { workspaceId: string })[];
};
export type TaskPayload = Omit<
  Task,
  | "id"
  | "createdAt"
  | "updatedAt"
  | "completedAt"
  | "parentId"
  | "assigneeId"
  | "tagIds"
  | "position"
> & {
  parentId?: string | null;
  assigneeId?: string | null;
  tagIds?: string[];
  position?: number;
};

/** authorName is null for comments written before authors were recorded. */
export type Comment = {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  authorId: string | null;
  authorName: string | null;
};
export type ActivityEntry = {
  seq: number;
  id: string;
  at: string;
  taskId: string;
  /** Title of the ticket the entry belongs to; null once that ticket is deleted. */
  taskTitle: string | null;
  kind: string;
  detail: string;
  hash: string;
  prevHash: string;
  /** Who made the change; null for entries written before actors were recorded, and for webhook lines. */
  actorId: string | null;
  actorName: string | null;
};
export type ActivityCheck = {
  total: number;
  intact: boolean;
  brokenAt: number | null;
};
export type Automation = {
  id: string;
  status: Status;
  url: string;
  createdAt: string;
};

/** GET /api/state. Without `since`: full snapshot. With `since`: docs changed after it plus deleted ids. */
export type SyncPayload = TrackerState & {
  full: boolean;
  deleted: { projects: string[]; tasks: string[] };
  serverTime: string;
};

/** YYYY-MM-DD that is a real calendar date (rejects 2026-13-01 and 2026-02-30). */
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const dueDate = z.string().refine(isIsoDate, "Use a real date, YYYY-MM-DD");
const day = dueDate;

const taskFields = {
  title: z.string().trim().min(1, "Title is required").max(200),
  notes: z.string().max(5000),
  projectId: z.string().min(1).nullable(),
  status: z.enum(STATUSES),
  priority: z.enum(PRIORITIES),
  dueDate: dueDate.nullable(),
  parentId: z.string().min(1).nullable(),
  assigneeId: z.string().min(1).nullable(),
  startDate: day,
  endDate: day,
  tagIds: z.array(z.uuid()).max(50, "At most 50 tags on one ticket"),
};

// Client-generated ids let an offline create be retried safely: a repeated POST with the same id is a no-op.
const clientId = z.uuid().optional();

export const taskCreateSchema = z
  .object({
    id: clientId,
    ...taskFields,
    notes: taskFields.notes.default(""),
    projectId: taskFields.projectId.default(null),
    status: taskFields.status.default("todo"),
    priority: taskFields.priority.default("medium"),
    dueDate: taskFields.dueDate.default(null),
    parentId: taskFields.parentId.default(null),
    assigneeId: taskFields.assigneeId.default(null),
    // Missing dates default on the server: start today, end on the start day.
    startDate: taskFields.startDate.optional(),
    endDate: taskFields.endDate.optional(),
    tagIds: taskFields.tagIds.default([]),
  })
  .refine((t) => !t.startDate || !t.endDate || t.endDate >= t.startDate, {
    message: "The end date is before the start date",
    path: ["endDate"],
  });
export const taskPatchSchema = z
  .object({ ...taskFields, position: z.number().finite() })
  .partial();

export const periodRuleSchema = z
  .object({
    kind: z.enum(PERIOD_KINDS),
    sprintDays: z
      .number()
      .int()
      .min(
        SPRINT_DAYS_MIN,
        `Sprints are ${SPRINT_DAYS_MIN} to ${SPRINT_DAYS_MAX} days`,
      )
      .max(SPRINT_DAYS_MAX),
    sprintStart: dueDate.nullable(),
  })
  .refine((r) => r.kind !== "sprint" || r.sprintStart !== null, {
    message: "Pick the first day of sprint 1",
    path: ["sprintStart"],
  });
export const customPeriodSchema = z
  .object({
    name: z.string().trim().min(1, "Give the period a name").max(60),
    startDate: day,
    endDate: day,
  })
  .refine((p) => p.endDate >= p.startDate, {
    message: "The end date is before the start date",
    path: ["endDate"],
  });

export const commentSchema = z.object({
  body: z.string().trim().min(1, "Comment is empty").max(2000),
});

/** Why a comment is reported. The labels are shown to members and admins. */
export const REPORT_REASONS = [
  "harassment",
  "abuse",
  "spam",
  "personal_data",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  harassment: "Harassment",
  abuse: "Abusive language",
  spam: "Spam",
  personal_data: "Personal data",
  other: "Other",
};
export const commentReportSchema = z.object({
  reason: z.enum(REPORT_REASONS, { message: "Pick a reason." }),
  note: z.string().trim().max(500).optional().default(""),
});
export const reportActionSchema = z.object({
  action: z.enum(["dismiss", "suspend", "ban"]),
});
export const orgBanSchema = z.object({
  orgId: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(1, "Give a reason. It is shown in the audit log.")
    .max(500),
});

const httpUrl = z
  .url("Enter a full URL")
  .max(500)
  .refine((u) => /^https?:\/\//.test(u), "Only http and https links");
export const automationSchema = z.object({
  status: z.enum(STATUSES),
  url: httpUrl,
});

export const projectFields = {
  name: z.string().trim().min(1, "Name is required").max(60),
  color: z.enum(COLORS),
  workspaceId: z.uuid(),
};
export const projectCreateSchema = z.object({ id: clientId, ...projectFields });
export const projectPatchSchema = z.object(projectFields).partial();

export const userCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  role: z.enum(["admin", "member"]).default("member"),
});
export const memberSchema = z.object({ userId: z.uuid() });

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  periodRule: periodRuleSchema.optional(),
});
/** A rename, a period change, or both. */
export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60).optional(),
  periodRule: periodRuleSchema.optional(),
});

// Tag names are unique per workspace, ignoring case.
export const tagCreateSchema = z.object({
  workspaceId: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1, "Tag name is required")
    .max(30, "Tags are at most 30 characters"),
});
