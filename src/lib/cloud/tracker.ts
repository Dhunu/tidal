import { createHash, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import {
  PERMISSION_META,
  isPredefinedRole,
  withPrerequisites,
  type PermissionKey,
} from "@/lib/permissions";
import type { Role } from "@/lib/cloud/invites";
import {
  PREDEFINED_NAME_KEYS,
  customRoleLookup,
  grantsFor,
  listRoles,
  roleIdsGranting,
  roleNameKey,
  toRoleView,
  validRoleName,
  type RoleDoc,
  type RoleView,
} from "@/lib/cloud/roles";
import type {
  ActivityCheck,
  ActivityEntry,
  Automation,
  Color,
  Comment,
  Priority,
  Project,
  ReportReason,
  Status,
  Tag,
  Task,
  TrackerState,
  Workspace,
} from "@/lib/model";
import { insertReport } from "@/lib/cloud/reports";
import {
  DEFAULT_PERIOD_RULE,
  validSprintDays,
  type CustomPeriod,
  type PeriodRule,
} from "@/lib/periods";

/** Who is asking. Built from the session and membership for every request. */
export type Actor = {
  userId: string;
  orgId: string;
  role: Role;
  workspaceIds: string[];
};

/** A business rule refused the change. The message is shown to the user as is. */
export class RuleError extends Error {}

export type TaskInput = {
  title: string;
  notes: string;
  projectId: string | null;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  parentId: string | null;
  assigneeId?: string | null;
  /** Both optional on create: the server starts a ticket today and ends it on the same day. */
  startDate?: string;
  endDate?: string;
  tagIds: string[];
  /** Board order; only changed by drops on the board. */
  position?: number;
};

type Base = { _id: string; orgId: string; deletedAt: Date | null };
type WorkspaceDoc = Base & {
  name: string;
  archivedAt: Date | null;
  createdAt: Date;
  periodRule?: PeriodRule;
};
type PeriodDoc = Base & {
  workspaceId: string;
  name: string;
  startDate: string;
  endDate: string;
  createdAt: Date;
};
type ProjectDoc = Base & {
  workspaceId: string;
  name: string;
  color: Color;
  createdAt: Date;
};
type TagDoc = Base & { workspaceId: string; name: string; createdAt: Date };
type TaskDoc = Base & {
  workspaceId: string | null;
  projectId: string | null;
  parentId: string | null;
  /** Missing on tickets written before assignees existed: read as unassigned. */
  assigneeId?: string | null;
  title: string;
  notes: string;
  status: Status;
  priority: Priority;
  dueDate: string | null;
  tagIds: string[];
  /** Missing on tickets written before dates existed; toTask fills them in. */
  startDate?: string;
  endDate?: string;
  /** Missing on tickets written before the board had a manual order: read as 0. */
  position?: number;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};
/** authorId is missing on comments written before authors were recorded. */
type CommentDoc = Base & {
  taskId: string;
  body: string;
  createdAt: Date;
  authorId?: string | null;
};
type AutomationDoc = Base & { status: Status; url: string; createdAt: Date };
type ActivityDoc = {
  _id: string;
  orgId: string;
  seq: number;
  at: string;
  taskId: string;
  kind: string;
  detail: string;
  prevHash: string;
  hash: string;
  /** Who made the change. Missing or null for entries written before this was recorded, and for webhook lines. */
  actorId?: string | null;
};
type OrgDoc = { _id: string; name: string };
/** generation changes every time someone joins, so a session from an earlier membership never works again. */
type MembershipDoc = {
  _id: string;
  orgId: string;
  userId: string;
  role: Role;
  workspaceIds: string[];
  generation?: string;
};
type LockDoc = { _id: string; holder: string; at: Date };
const LOCK_STALE_MS = 15_000;
type UserRow = { _id: string; name: string; email: string | null };
type SessionRow = { _id: string; orgId: string; userId: string };
type InviteRow = {
  _id: string;
  orgId: string;
  email: string;
  role: Role;
  expiresAt: Date;
  usedAt: Date | null;
};

export type TeamPerson = {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  workspaceIds: string[];
  isYou: boolean;
};
export type TeamInvite = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
};
export type Team = {
  people: TeamPerson[];
  invites: TeamInvite[];
  workspaces: { id: string; name: string }[];
  roles: RoleView[];
};

// ---- Activity log: append-only, each entry hashes the entry before it. Same formula as the SQLite version. ----

// The actor joins the hash only when there is one, so entries written before actors were recorded still verify.
export const hashEntry = (
  prev: string,
  id: string,
  at: string,
  taskId: string,
  kind: string,
  detail: string,
  actorId: string | null = null,
) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        actorId === null
          ? [prev, id, at, taskId, kind, detail]
          : [prev, id, at, taskId, kind, detail, actorId],
      ),
    )
    .digest("hex");

const TRACKED_FIELDS = [
  "title",
  "notes",
  "projectId",
  "priority",
  "dueDate",
  "parentId",
  "startDate",
  "endDate",
] as const;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase());
const uniq = (ids: string[]) => [...new Set(ids)];
const isDuplicateKey = (e: unknown) => (e as { code?: number }).code === 11000;

const toWorkspace = (d: WorkspaceDoc): Workspace => ({
  id: d._id,
  orgId: d.orgId,
  name: d.name,
  archivedAt: iso(d.archivedAt),
  periodRule: d.periodRule ?? DEFAULT_PERIOD_RULE,
});
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const toProject = (d: ProjectDoc): Project => ({
  id: d._id,
  workspaceId: d.workspaceId,
  name: d.name,
  color: d.color,
});
const toTag = (d: TagDoc): Tag => ({
  id: d._id,
  workspaceId: d.workspaceId,
  name: d.name,
});
const toTask = (d: TaskDoc): Task => ({
  id: d._id,
  projectId: d.projectId,
  title: d.title,
  notes: d.notes,
  status: d.status,
  priority: d.priority,
  dueDate: d.dueDate,
  parentId: d.parentId,
  assigneeId: d.assigneeId ?? null,
  tagIds: d.tagIds,
  position: d.position ?? 0,
  // Old tickets have no dates: they start on the day they were created and end on their due date.
  startDate: d.startDate ?? dayOf(d.createdAt),
  endDate: d.endDate ?? d.dueDate ?? d.startDate ?? dayOf(d.createdAt),
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
  completedAt: iso(d.completedAt),
});

/**
 * The tracker's data rules on Atlas. Every function acts as `actor` and only sees its org.
 * Admins see every workspace; everyone else sees the workspaces they are a member of.
 * Viewers can read but not change anything.
 */
export function tracker(db: Db, actor: Actor) {
  const orgId = actor.orgId;
  const workspaces = db.collection<WorkspaceDoc>("workspaces");
  const projects = db.collection<ProjectDoc>("projects");
  const tags = db.collection<TagDoc>("tags");
  const periods = db.collection<PeriodDoc>("periods");
  const tasks = db.collection<TaskDoc>("tasks");
  const comments = db.collection<CommentDoc>("comments");
  const automations = db.collection<AutomationDoc>("automations");
  const activity = db.collection<ActivityDoc>("activity");
  const orgs = db.collection<OrgDoc>("orgs");
  const memberships = db.collection<MembershipDoc>("memberships");
  const sessions = db.collection<SessionRow>("sessions");
  const locks = db.collection<LockDoc>("locks");
  const users = db.collection<UserRow>("users");
  const invites = db.collection<InviteRow>("invites");

  // Grants come from the actor's role, read once per request. A deleted or unknown role grants nothing.
  let grantSet: Promise<Set<PermissionKey>> | null = null;
  const lookup = customRoleLookup(db, orgId);
  const grants = () => (grantSet ??= grantsFor(actor.role, lookup));
  const has = async (key: PermissionKey) => (await grants()).has(key);
  const grantsOfRole = (roleId: string) => grantsFor(roleId, lookup);
  const canList = async (ws: string) =>
    (await has("see_all_workspaces")) || actor.workspaceIds.includes(ws);
  const assertCan = async (key: PermissionKey) => {
    if (!(await has(key)))
      throw new RuleError(`Your role cannot ${PERMISSION_META[key].action}.`);
  };
  async function assertRoleExists(roleId: string) {
    if (!isPredefinedRole(roleId) && !(await lookup(roleId)))
      throw new RuleError("That role doesn't exist.");
  }
  /** Display names for the people behind some ids. Unknown or missing ids are left out. */
  async function namesOf(
    ids: (string | null | undefined)[],
  ): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (wanted.length === 0) return new Map();
    const rows = await users.find({ _id: { $in: wanted } }).toArray();
    return new Map(rows.map((u) => [u._id, u.name]));
  }
  const LAST_MANAGER = "Keep at least one role that can manage the team.";
  const ONE_ADMIN =
    "Only one person can be admin. Use Make admin on their row to hand it over.";
  /** True when someone other than `userId` holds the predefined admin role. An organisation has at most one. */
  async function anotherAdmin(userId: string): Promise<boolean> {
    return (
      (await memberships.countDocuments({
        orgId,
        role: "admin",
        userId: { $ne: userId },
      })) > 0
    );
  }
  /** True when someone other than `except` still holds a role that can manage the team. */
  async function teamManagerLeft(except: {
    userId?: string;
    roleId?: string;
  }): Promise<boolean> {
    const ids = (await roleIdsGranting(db, orgId, "manage_team")).filter(
      (id) => id !== except.roleId,
    );
    if (ids.length === 0) return false;
    const filter: Record<string, unknown> = { orgId, role: { $in: ids } };
    if (except.userId) filter.userId = { $ne: except.userId };
    return (await memberships.countDocuments(filter)) > 0;
  }

  /** A parent must be a live ticket this actor can see. Used on create and on re-parenting. */
  /** Only admins and members can be assigned; guests and viewers cannot. */
  async function assertAssignable(userId: string) {
    const m = await memberships.findOne({ orgId, userId });
    if (!m || (m.role !== "admin" && m.role !== "member"))
      throw new RuleError("Only admins and members can be assigned tasks");
  }
  async function nameOf(userId: string | null): Promise<string> {
    if (!userId) return "nobody";
    const u = await users.findOne({ _id: userId });
    return u?.name ?? "Unknown";
  }

  async function assertParentVisible(parentId: string, selfId?: string) {
    if (selfId && parentId === selfId)
      throw new RuleError("A ticket cannot be its own parent.");
    const parent = await tasks.findOne({
      _id: parentId,
      orgId,
      deletedAt: null,
    });
    if (!parent || !(await taskVisible(parent)))
      throw new RuleError("Parent ticket not found");
  }

  /** Listable, not archived, and in this org. Archived workspaces are hidden from everyone, admins included. */
  async function canSee(ws: string): Promise<boolean> {
    if (!(await canList(ws))) return false;
    const doc = await workspaces.findOne({ _id: ws, orgId, deletedAt: null });
    return doc !== null && doc.archivedAt === null;
  }

  async function projectWorkspace(projectId: string): Promise<string | null> {
    const p = await projects.findOne({
      _id: projectId,
      orgId,
      deletedAt: null,
    });
    return p ? p.workspaceId : null;
  }

  /** A ticket with no project belongs to no team, so everyone can see it. */
  async function projectAccessible(projectId: string | null): Promise<boolean> {
    if (projectId === null) return true;
    const ws = await projectWorkspace(projectId);
    return ws !== null && (await canSee(ws));
  }

  /** A ticket in a project follows the project. One without a project is org-wide, unless it kept its workspace (after its project was deleted). */
  async function taskVisible(task: {
    projectId: string | null;
    workspaceId?: string | null;
  }): Promise<boolean> {
    if (task.projectId !== null) return projectAccessible(task.projectId);
    return !task.workspaceId || (await canSee(task.workspaceId));
  }

  /** Serialises changes that must see each other: admin changes, and workspace or project removals that check a count first. */
  async function withLock<T>(key: string, run: () => Promise<T>): Promise<T> {
    const id = `${orgId}:${key}`;
    const holder = randomUUID();
    for (let attempt = 0; ; attempt++) {
      try {
        await locks.insertOne({ _id: id, holder, at: new Date() });
        break;
      } catch (e) {
        if (!isDuplicateKey(e)) throw e;
        // A lock held longer than LOCK_STALE_MS belongs to a request that died; take it over.
        const took = await locks.updateOne(
          { _id: id, at: { $lt: new Date(Date.now() - LOCK_STALE_MS) } },
          { $set: { holder, at: new Date() } },
        );
        if (took.modifiedCount === 1) break;
        if (attempt >= 30)
          throw new RuleError(
            "Someone else is changing this right now. Try again.",
          );
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    try {
      return await run();
    } finally {
      await locks.deleteOne({ _id: id, holder });
    }
  }

  /** Every workspace and project this actor may see, plus the live ids used to filter tasks and tags. */
  async function visible() {
    const wsDocs = await workspaces
      .find({ orgId, deletedAt: null })
      .sort({ createdAt: 1 })
      .toArray();
    const seeAll = await has("see_all_workspaces");
    const manageWorkspaces = await has("manage_workspaces");
    const shown = wsDocs.filter(
      (w) =>
        (seeAll || actor.workspaceIds.includes(w._id)) &&
        (!w.archivedAt || manageWorkspaces),
    );
    const live = new Set(shown.filter((w) => !w.archivedAt).map((w) => w._id));
    const projectDocs = (
      await projects
        .find({ orgId, deletedAt: null })
        .sort({ createdAt: 1 })
        .toArray()
    ).filter((p) => live.has(p.workspaceId));
    return {
      shown,
      live,
      projectDocs,
      projectIds: new Set(projectDocs.map((p) => p._id)),
    };
  }

  /** Ids of the org's live (not archived, not deleted) workspaces. */
  async function liveWorkspaceIds(): Promise<string[]> {
    return (
      await workspaces
        .find(
          { orgId, deletedAt: null, archivedAt: null },
          { projection: { _id: 1 } },
        )
        .toArray()
    ).map((w) => w._id);
  }

  async function tagNamesOf(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    return (await tags.find({ _id: { $in: ids }, orgId }).toArray())
      .sort(byName)
      .map((t) => t.name);
  }

  async function checkTags(
    projectId: string | null,
    tagIds: string[],
  ): Promise<string | null> {
    const ids = uniq(tagIds);
    if (projectId === null) {
      if (ids.length)
        throw new RuleError("Add the ticket to a project before tagging it");
      return null;
    }
    const ws = await projectWorkspace(projectId);
    if (ids.length === 0) return ws;
    const count = await tags.countDocuments({
      _id: { $in: ids },
      orgId,
      workspaceId: ws ?? "",
      deletedAt: null,
    });
    if (count !== ids.length)
      throw new RuleError("A tag does not belong to this ticket's workspace");
    return ws;
  }

  async function appendActivity(
    taskId: string,
    kind: string,
    detail: string,
    actorId: string | null = actor.userId,
  ): Promise<void> {
    // The unique (orgId, seq) index makes two writers collide instead of forking the chain; the loser retries.
    for (let attempt = 0; ; attempt++) {
      const last = await activity
        .find({ orgId })
        .sort({ seq: -1 })
        .limit(1)
        .next();
      const prev = last?.hash ?? "";
      const id = randomUUID();
      const at = new Date().toISOString();
      try {
        await activity.insertOne({
          _id: id,
          orgId,
          seq: (last?.seq ?? 0) + 1,
          at,
          taskId,
          kind,
          detail,
          actorId,
          prevHash: prev,
          hash: hashEntry(prev, id, at, taskId, kind, detail, actorId),
        });
        return;
      } catch (e) {
        if (!isDuplicateKey(e) || attempt >= 4) throw e;
      }
    }
  }

  function logWebhook(taskId: string, text: string) {
    appendActivity(taskId, "webhook", text, null).catch(() => undefined);
  }

  async function fireAutomations(task: Task, from: Status, to: Status) {
    const rules = await automations
      .find({ orgId, status: to, deletedAt: null })
      .toArray();
    const body = JSON.stringify({
      event: "task.status_changed",
      at: new Date().toISOString(),
      from,
      to,
      task: {
        id: task.id,
        title: task.title,
        projectId: task.projectId,
        status: task.status,
        priority: task.priority,
        dueDate: task.dueDate,
        startDate: task.startDate,
        endDate: task.endDate,
      },
    });
    for (const { url } of rules) {
      // Fire and forget: a slow or dead endpoint never delays the save. The result goes into the activity log.
      fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(5000),
      })
        .then((res) => logWebhook(task.id, `webhook answered ${res.status}`))
        .catch(() => logWebhook(task.id, "webhook failed"));
    }
  }

  return {
    async getState(): Promise<TrackerState> {
      const org = await orgs.findOne({ _id: orgId });
      const v = await visible();
      const taskDocs = (
        await tasks
          .find({ orgId, deletedAt: null })
          .sort({ createdAt: -1 })
          .toArray()
      ).filter((t) =>
        t.projectId === null
          ? t.workspaceId === null || v.live.has(t.workspaceId)
          : v.projectIds.has(t.projectId),
      );
      const tagDocs = (await tags.find({ orgId, deletedAt: null }).toArray())
        .filter((t) => v.live.has(t.workspaceId))
        .sort(byName);
      const assignable = await memberships
        .find({ orgId, role: { $in: ["admin", "member"] } })
        .toArray();
      const assignableUsers = await users
        .find({ _id: { $in: assignable.map((m) => m.userId) } })
        .toArray();
      return {
        orgs: org ? [{ id: org._id, name: org.name }] : [],
        people: assignableUsers
          .map((u) => ({ id: u._id, name: u.name }))
          .sort(byName),
        workspaces: v.shown.map(toWorkspace),
        projects: v.projectDocs.map(toProject),
        tags: tagDocs.map(toTag),
        tasks: taskDocs.map(toTask),
        periods: (
          await periods
            .find({ orgId, deletedAt: null })
            .sort({ startDate: 1 })
            .toArray()
        )
          .filter((p) => v.live.has(p.workspaceId))
          .map((p) => ({
            id: p._id,
            workspaceId: p.workspaceId,
            name: p.name,
            startDate: p.startDate,
            endDate: p.endDate,
          })),
      };
    },

    /** With a task id: its entries plus every subtask's, at any depth, newest first. Without one: everything this actor may see. */
    async listActivity(taskId?: string, limit = 200): Promise<ActivityEntry[]> {
      if (taskId) {
        const task = await tasks.findOne({
          _id: taskId,
          orgId,
          deletedAt: null,
        });
        if (!task || !(await taskVisible(task))) return [];
      }
      const allTasks = await tasks
        .find(
          { orgId },
          {
            projection: { title: 1, parentId: 1, projectId: 1, workspaceId: 1 },
          },
        )
        .toArray();
      const titles = new Map(allTasks.map((t) => [t._id, t.title]));
      const filter: Record<string, unknown> = { orgId };
      if (taskId) {
        const children = new Map<string, string[]>();
        for (const t of allTasks)
          if (t.parentId)
            children.set(t.parentId, [
              ...(children.get(t.parentId) ?? []),
              t._id,
            ]);
        const scope = new Set([taskId]);
        const queue = [taskId];
        while (queue.length) {
          for (const child of children.get(queue.shift()!) ?? []) {
            if (!scope.has(child)) {
              scope.add(child);
              queue.push(child);
            }
          }
        }
        const scopedTasks = allTasks.filter((t) => scope.has(t._id));
        const shownScope: string[] = [];
        for (const t of scopedTasks)
          if (await taskVisible(t)) shownScope.push(t._id);
        filter.taskId = { $in: shownScope };
      } else if (!(await has("see_all_workspaces"))) {
        const v = await visible();
        const shown = allTasks
          .filter((t) =>
            t.projectId === null
              ? t.workspaceId === null || v.live.has(t.workspaceId)
              : v.projectIds.has(t.projectId),
          )
          .map((t) => t._id);
        filter.taskId = { $in: shown };
      }
      const canSeeWebhooks = await has("manage_automations");
      const rows = await activity
        .find(filter)
        .sort({ seq: -1 })
        .limit(limit)
        .toArray();
      const actorNames = await namesOf(rows.map((r) => r.actorId));
      return rows.map((r) => ({
        seq: r.seq,
        id: r._id,
        at: r.at,
        taskId: r.taskId,
        taskTitle: titles.get(r.taskId) ?? null,
        actorId: r.actorId ?? null,
        actorName: actorNames.get(r.actorId ?? "") ?? null,
        kind: r.kind,
        // Webhook lines were written with the URL. Admins see them as they are; everyone else sees that a call happened.
        detail:
          !canSeeWebhooks && r.kind === "webhook" ? "webhook call" : r.detail,
        hash: r.hash,
        prevHash: r.prevHash,
      }));
    },

    /** Walks the whole org's chain. Any edited, deleted or reordered row breaks the link at that point. */
    async verifyActivity(): Promise<ActivityCheck> {
      const rows = await activity.find({ orgId }).sort({ seq: 1 }).toArray();
      let prev = "";
      for (const r of rows) {
        const ok =
          r.prevHash === prev &&
          hashEntry(
            r.prevHash,
            r._id,
            r.at,
            r.taskId,
            r.kind,
            r.detail,
            r.actorId ?? null,
          ) === r.hash;
        if (!ok) return { total: rows.length, intact: false, brokenAt: r.seq };
        prev = r.hash;
      }
      return { total: rows.length, intact: true, brokenAt: null };
    },

    async createTask(input: TaskInput & { id?: string }): Promise<Task> {
      await assertCan("edit");
      // A client-supplied id makes a retried create a no-op (see taskCreateSchema).
      if (input.id) {
        const existing = await tasks.findOne({ _id: input.id, orgId });
        if (existing) {
          if (existing.deletedAt || !(await taskVisible(existing)))
            throw new RuleError("That ticket id is already used.");
          return toTask(existing);
        }
      }
      if (!(await projectAccessible(input.projectId)))
        throw new RuleError("Project not found");
      if (input.parentId) await assertParentVisible(input.parentId);
      if (input.assigneeId) await assertAssignable(input.assigneeId);
      const workspaceId = await checkTags(input.projectId, input.tagIds);
      const id = input.id ?? randomUUID();
      const now = new Date();
      const tagIds = uniq(input.tagIds);
      const startDate = input.startDate ?? dayOf(now);
      const endDate = input.endDate ?? startDate;
      if (endDate < startDate)
        throw new RuleError("The end date is before the start date");
      await tasks.insertOne({
        _id: id,
        orgId,
        workspaceId,
        projectId: input.projectId,
        parentId: input.parentId,
        assigneeId: input.assigneeId ?? null,
        title: input.title,
        notes: input.notes,
        status: input.status,
        priority: input.priority,
        dueDate: input.dueDate,
        startDate,
        endDate,
        tagIds,
        // A new ticket goes above everything in the board's manual order.
        position: -now.getTime(),
        createdAt: now,
        updatedAt: now,
        completedAt: input.status === "done" ? now : null,
        deletedAt: null,
      });
      await appendActivity(id, "created", input.title);
      if (input.assigneeId)
        await appendActivity(id, "assigned", await nameOf(input.assigneeId));
      if (tagIds.length)
        await appendActivity(
          id,
          "tags",
          (await tagNamesOf(tagIds)).join(", ") || "none",
        );
      return toTask((await tasks.findOne({ _id: id }))!);
    },

    async updateTask(
      id: string,
      patch: Partial<TaskInput>,
    ): Promise<Task | null> {
      await assertCan("edit");
      const current = await tasks.findOne({ _id: id, orgId, deletedAt: null });
      if (!current || !(await taskVisible(current))) return null;
      if (
        patch.projectId !== undefined &&
        !(await projectAccessible(patch.projectId))
      )
        throw new RuleError("Project not found");
      if (patch.parentId) await assertParentVisible(patch.parentId, id);
      if (patch.assigneeId) await assertAssignable(patch.assigneeId);
      const before = toTask(current);
      // A parent can only be marked done once every direct subtask is done.
      if (patch.status === "done" && before.status !== "done") {
        const open = await tasks.countDocuments({
          orgId,
          parentId: id,
          status: { $ne: "done" },
          deletedAt: null,
        });
        if (open > 0)
          throw new RuleError(
            `Finish ${open} open subtask${open === 1 ? "" : "s"} before marking this done`,
          );
      }
      const next = { ...before, ...patch };
      if (next.endDate < next.startDate)
        throw new RuleError("The end date is before the start date");
      const workspaceId = await checkTags(next.projectId, next.tagIds);
      const now = new Date();
      // completedAt is set on the first move to done and cleared when it leaves done.
      const completedAt =
        next.status === "done"
          ? current.status === "done"
            ? current.completedAt
            : now
          : null;
      // Only the fields in the patch are written, so two people editing different fields do not undo each other.
      const $set: Record<string, unknown> = { updatedAt: now };
      for (const key of [
        "title",
        "notes",
        "projectId",
        "status",
        "priority",
        "dueDate",
        "parentId",
        "assigneeId",
        "startDate",
        "endDate",
        "position",
      ] as const) {
        if (patch[key] !== undefined) $set[key] = next[key];
      }
      if (patch.status !== undefined) $set.completedAt = completedAt;
      if (patch.tagIds !== undefined) $set.tagIds = uniq(next.tagIds);
      if (patch.projectId !== undefined || patch.tagIds !== undefined)
        $set.workspaceId = workspaceId;
      await tasks.updateOne({ _id: id, orgId }, { $set });
      if (before.status !== next.status) {
        await appendActivity(id, "status", `${before.status} → ${next.status}`);
        await fireAutomations({ ...next, id }, before.status, next.status);
      }
      if (before.assigneeId !== next.assigneeId)
        await appendActivity(id, "assigned", await nameOf(next.assigneeId));
      const changed = TRACKED_FIELDS.filter((f) => before[f] !== next[f]);
      if (changed.length)
        await appendActivity(id, "updated", changed.join(", "));
      if (patch.tagIds) {
        const was = (await tagNamesOf(before.tagIds)).join("|");
        const names = await tagNamesOf(uniq(patch.tagIds));
        if (was !== names.join("|"))
          await appendActivity(id, "tags", names.join(", ") || "none");
      }
      return toTask((await tasks.findOne({ _id: id }))!);
    },

    async deleteTask(id: string): Promise<boolean> {
      await assertCan("edit");
      const task = await tasks.findOne({ _id: id, orgId, deletedAt: null });
      if (!task || !(await taskVisible(task))) return false;
      const now = new Date();
      await tasks.updateOne(
        { _id: id, orgId },
        { $set: { deletedAt: now, updatedAt: now } },
      );
      // Subtasks lose their parent but stay, like tasks do when their project is deleted.
      await tasks.updateMany(
        { orgId, parentId: id },
        { $set: { parentId: null } },
      );
      await appendActivity(id, "deleted", task.title);
      return true;
    },

    async listComments(taskId: string): Promise<Comment[]> {
      const task = await tasks.findOne({ _id: taskId, orgId, deletedAt: null });
      if (!task || !(await taskVisible(task))) return [];
      const rows = await comments
        .find({ orgId, taskId, deletedAt: null })
        .sort({ createdAt: 1 })
        .toArray();
      const authorNames = await namesOf(rows.map((c) => c.authorId));
      return rows.map((c) => ({
        id: c._id,
        taskId: c.taskId,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        authorId: c.authorId ?? null,
        authorName: authorNames.get(c.authorId ?? "") ?? null,
      }));
    },

    async addComment(taskId: string, body: string): Promise<Comment | null> {
      await assertCan("comment");
      const task = await tasks.findOne({ _id: taskId, orgId, deletedAt: null });
      if (!task || !(await taskVisible(task))) return null;
      const id = randomUUID();
      const createdAt = new Date();
      await comments.insertOne({
        _id: id,
        orgId,
        taskId,
        body,
        createdAt,
        deletedAt: null,
        authorId: actor.userId,
      });
      await appendActivity(taskId, "comment", body.slice(0, 120));
      const authorName =
        (await namesOf([actor.userId])).get(actor.userId) ?? null;
      return {
        id,
        taskId,
        body,
        createdAt: createdAt.toISOString(),
        authorId: actor.userId,
        authorName,
      };
    },

    /** Reports a comment to the platform admin. Only people who can see the ticket can report, and not their own comment. */
    async reportComment(
      commentId: string,
      reason: ReportReason,
      note: string,
    ): Promise<{ id: string } | null> {
      const comment = await comments.findOne({
        _id: commentId,
        orgId,
        deletedAt: null,
      });
      if (!comment) return null;
      const task = await tasks.findOne({
        _id: comment.taskId,
        orgId,
        deletedAt: null,
      });
      if (!task || !(await taskVisible(task))) return null;
      if (comment.authorId === actor.userId)
        throw new RuleError("You can't report your own comment.");
      if (!comment.authorId)
        throw new RuleError("This comment has no author to report.");
      const id = await insertReport(db, {
        source: "member",
        reason,
        note,
        orgId,
        commentId,
        taskId: comment.taskId,
        authorId: comment.authorId,
        body: comment.body,
        reporterId: actor.userId,
      });
      return { id };
    },

    async listAutomations(): Promise<Automation[]> {
      await assertCan("manage_automations");
      const rows = await automations
        .find({ orgId, deletedAt: null })
        .sort({ createdAt: 1 })
        .toArray();
      return rows.map((a) => ({
        id: a._id,
        status: a.status,
        url: a.url,
        createdAt: a.createdAt.toISOString(),
      }));
    },

    async createAutomation(status: Status, url: string): Promise<Automation> {
      await assertCan("manage_automations");
      const id = randomUUID();
      const createdAt = new Date();
      await automations.insertOne({
        _id: id,
        orgId,
        status,
        url,
        createdAt,
        deletedAt: null,
      });
      return { id, status, url, createdAt: createdAt.toISOString() };
    },

    async deleteAutomation(id: string): Promise<boolean> {
      await assertCan("manage_automations");
      const res = await automations.updateOne(
        { _id: id, orgId, deletedAt: null },
        { $set: { deletedAt: new Date() } },
      );
      return res.matchedCount > 0;
    },

    // ---- Workspaces ----

    async createWorkspace(
      name: string,
      periodRule: PeriodRule = DEFAULT_PERIOD_RULE,
    ): Promise<Workspace> {
      await assertCan("manage_workspaces");
      const id = randomUUID();
      const createdAt = new Date();
      await workspaces.insertOne({
        _id: id,
        orgId,
        name,
        archivedAt: null,
        createdAt,
        deletedAt: null,
        periodRule,
      });
      return { id, orgId, name, archivedAt: null, periodRule };
    },

    /** Sets how a workspace cuts its time (months, quarters or sprints). Tickets keep their dates. */
    async setPeriodRule(
      id: string,
      rule: PeriodRule,
    ): Promise<Workspace | null> {
      await assertCan("manage_workspaces");
      if (rule.kind === "sprint" && !validSprintDays(rule.sprintDays))
        throw new RuleError("Sprints are 7 to 60 days");
      if (!(await canSee(id))) return null;
      await workspaces.updateOne(
        { _id: id, orgId },
        { $set: { periodRule: rule } },
      );
      const doc = await workspaces.findOne({ _id: id, orgId });
      return doc ? toWorkspace(doc) : null;
    },

    /** Adds a custom period to a workspace. Admins only. */
    async createPeriod(
      workspaceId: string,
      input: { name: string; startDate: string; endDate: string },
    ): Promise<CustomPeriod | null> {
      await assertCan("manage_workspaces");
      if (!(await canSee(workspaceId))) return null;
      const id = randomUUID();
      await periods.insertOne({
        _id: id,
        orgId,
        workspaceId,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
        createdAt: new Date(),
        deletedAt: null,
      });
      return {
        id,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
      };
    },

    async updatePeriod(
      id: string,
      input: { name: string; startDate: string; endDate: string },
    ): Promise<CustomPeriod | null> {
      await assertCan("manage_workspaces");
      const doc = await periods.findOne({ _id: id, orgId, deletedAt: null });
      if (!doc || !(await canSee(doc.workspaceId))) return null;
      await periods.updateOne(
        { _id: id, orgId },
        {
          $set: {
            name: input.name,
            startDate: input.startDate,
            endDate: input.endDate,
          },
        },
      );
      return {
        id,
        name: input.name,
        startDate: input.startDate,
        endDate: input.endDate,
      };
    },

    /** Removes a custom period. Its tickets stay where their dates put them. */
    async deletePeriod(id: string): Promise<boolean> {
      await assertCan("manage_workspaces");
      const doc = await periods.findOne({ _id: id, orgId, deletedAt: null });
      if (!doc || !(await canSee(doc.workspaceId))) return false;
      await periods.updateOne(
        { _id: id, orgId },
        { $set: { deletedAt: new Date() } },
      );
      return true;
    },

    async renameWorkspace(id: string, name: string): Promise<Workspace | null> {
      await assertCan("manage_workspaces");
      if (!(await canSee(id))) return null;
      await workspaces.updateOne({ _id: id, orgId }, { $set: { name } });
      const doc = await workspaces.findOne({ _id: id, orgId });
      return doc ? toWorkspace(doc) : null;
    },

    /** What archiving would hide: each project with its open tickets (anything not done). Admins only. */
    async workspaceArchiveSummary(id: string) {
      if (!(await has("manage_workspaces"))) return null;
      const ws = await workspaces.findOne({ _id: id, orgId, deletedAt: null });
      if (!ws) return null;
      const projectDocs = await projects
        .find({ orgId, workspaceId: id, deletedAt: null })
        .sort({ createdAt: 1 })
        .toArray();
      const rows = await Promise.all(
        projectDocs.map(async (p) => ({
          id: p._id,
          name: p.name,
          openTickets: await tasks.countDocuments({
            orgId,
            projectId: p._id,
            status: { $ne: "done" },
            deletedAt: null,
          }),
        })),
      );
      return {
        name: ws.name,
        projects: rows,
        openTickets: rows.reduce((n, p) => n + p.openTickets, 0),
      };
    },

    /** Archive hides the workspace's projects and tickets; restore brings them back. Nothing is deleted. */
    async setWorkspaceArchived(
      id: string,
      archived: boolean,
    ): Promise<boolean> {
      await assertCan("manage_workspaces");
      return withLock("structure", async () => {
        if (archived) {
          const live = await liveWorkspaceIds();
          if (live.includes(id) && live.length <= 1) {
            throw new RuleError(
              "Keep at least one workspace. Create another one before archiving this one.",
            );
          }
        }
        const res = await workspaces.updateOne(
          { _id: id, orgId, deletedAt: null },
          { $set: { archivedAt: archived ? new Date() : null } },
        );
        return res.matchedCount > 0;
      });
    },

    /** Gives a member access to a workspace. Returns false when the workspace does not exist. */
    async addWorkspaceMember(
      workspaceId: string,
      userId: string,
    ): Promise<boolean> {
      await assertCan("manage_team");
      if (
        !(await workspaces.findOne({
          _id: workspaceId,
          orgId,
          deletedAt: null,
        }))
      )
        return false;
      const membership = await memberships.findOne({ orgId, userId });
      if (!membership) throw new RuleError("User not found");
      await memberships.updateOne(
        { _id: membership._id },
        { $addToSet: { workspaceIds: workspaceId } },
      );
      return true;
    },

    // ---- Team and roles ----

    /** Everyone sees people, roles and the role list. Emails, invites and the workspace list are for people who manage the team. */
    async team(): Promise<Team> {
      const canManage = await has("manage_team");
      const rows = await memberships.find({ orgId }).toArray();
      const people = await users
        .find({ _id: { $in: rows.map((m) => m.userId) } })
        .toArray();
      const byId = new Map(people.map((u) => [u._id, u]));
      const list = rows
        .map((m) => ({
          id: m.userId,
          name: byId.get(m.userId)?.name ?? "Unknown",
          email: canManage ? (byId.get(m.userId)?.email ?? null) : null,
          role: m.role,
          workspaceIds:
            canManage || m.userId === actor.userId ? m.workspaceIds : [],
          isYou: m.userId === actor.userId,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const roles = await listRoles(db, orgId);
      if (!canManage)
        return { people: list, invites: [], workspaces: [], roles };
      const pending = await invites
        .find({ orgId, usedAt: null, expiresAt: { $gt: new Date() } })
        .sort({ expiresAt: -1 })
        .toArray();
      const live = await workspaces
        .find({ orgId, deletedAt: null, archivedAt: null })
        .sort({ createdAt: 1 })
        .toArray();
      return {
        people: list,
        invites: pending.map((i) => ({
          id: i._id,
          email: i.email,
          role: i.role,
          expiresAt: i.expiresAt.toISOString(),
        })),
        workspaces: live.map((w) => ({ id: w._id, name: w.name })),
        roles,
      };
    },

    /** Changes a person's role and/or the workspaces they can see. Roles that see every workspace ignore the list. */
    async setMember(
      userId: string,
      input: { role?: Role; workspaceIds?: string[] },
    ): Promise<boolean> {
      await assertCan("manage_team");
      if (input.role) await assertRoleExists(input.role);
      if (
        userId === actor.userId &&
        input.role &&
        input.role !== actor.role &&
        !(await grantsOfRole(input.role)).has("manage_team")
      ) {
        throw new RuleError("You can't lower your own role.");
      }
      return withLock("team", async () => {
        const target = await memberships.findOne({ orgId, userId });
        if (!target) return false;
        if (
          input.role === "admin" &&
          target.role !== "admin" &&
          (await anotherAdmin(userId))
        )
          throw new RuleError(ONE_ADMIN);
        const role = input.role ?? target.role;
        const managesBefore = (await grantsOfRole(target.role)).has(
          "manage_team",
        );
        if (
          managesBefore &&
          !(await grantsOfRole(role)).has("manage_team") &&
          !(await teamManagerLeft({ userId }))
        ) {
          throw new RuleError(LAST_MANAGER);
        }
        // Only the fields that were sent are written, so two admins editing one person do not undo each other.
        const $set: Partial<Pick<MembershipDoc, "role" | "workspaceIds">> = {};
        if (input.role) $set.role = input.role;
        if (input.workspaceIds) {
          const live = await workspaces
            .find({
              orgId,
              deletedAt: null,
              archivedAt: null,
              _id: { $in: input.workspaceIds },
            })
            .toArray();
          $set.workspaceIds = live.map((w) => w._id);
        }
        if (Object.keys($set).length)
          await memberships.updateOne({ _id: target._id }, { $set });
        return true;
      });
    },

    /**
     * Hands the admin role to someone else. Only the current admin can do it. The old admin becomes a member in
     * the same locked step; the demotion is written first, so a failure leaves no admin rather than two.
     */
    async transferAdmin(userId: string): Promise<boolean> {
      if (actor.role !== "admin")
        throw new RuleError("Only the admin can hand over admin.");
      if (userId === actor.userId)
        throw new RuleError("You are already the admin.");
      return withLock("team", async () => {
        const me = await memberships.findOne({ orgId, userId: actor.userId });
        if (me?.role !== "admin")
          throw new RuleError("Only the admin can hand over admin.");
        const target = await memberships.findOne({ orgId, userId });
        if (!target) return false;
        await memberships.updateOne(
          { _id: me._id },
          { $set: { role: "member" } },
        );
        await memberships.updateOne(
          { _id: target._id },
          { $set: { role: "admin" } },
        );
        return true;
      });
    },

    /**
     * Removes someone from the organisation. Order matters: invites are cancelled first, then the membership,
     * then sessions, so a failure part way leaves the person locked out rather than with a live invite.
     */
    async removeMember(userId: string): Promise<boolean> {
      await assertCan("manage_team");
      if (userId === actor.userId)
        throw new RuleError("You can't remove yourself.");
      return withLock("team", async () => {
        const target = await memberships.findOne({ orgId, userId });
        if (!target) return false;
        if (
          (await grantsOfRole(target.role)).has("manage_team") &&
          !(await teamManagerLeft({ userId }))
        )
          throw new RuleError(LAST_MANAGER);
        const person = await users.findOne({ _id: userId });
        if (person?.email)
          await invites.deleteMany({
            orgId,
            email: person.email,
            usedAt: null,
          });
        await memberships.deleteOne({ _id: target._id });
        await sessions.deleteMany({ orgId, userId });
        return true;
      });
    },

    /** Cancels a pending invite so its link stops working. */
    async revokeInvite(id: string): Promise<boolean> {
      await assertCan("manage_team");
      const result = await invites.deleteOne({ _id: id, orgId, usedAt: null });
      return result.deletedCount === 1;
    },

    /** Creates a custom role from a name and a checklist. Prerequisites are added, so a role is never half-formed. */
    async createRole(input: {
      name: string;
      permissions: PermissionKey[];
    }): Promise<RoleView> {
      await assertCan("manage_roles");
      const name = validRoleName(input.name);
      if (!name) throw new RuleError("Give the role a name.");
      if (PREDEFINED_NAME_KEYS.has(roleNameKey(name)))
        throw new RuleError("That name is already used.");
      const now = new Date();
      const doc: RoleDoc = {
        _id: randomUUID(),
        orgId,
        name,
        nameKey: roleNameKey(name),
        permissions: withPrerequisites(input.permissions),
        createdAt: now,
        updatedAt: now,
      };
      try {
        await db.collection<RoleDoc>("roles").insertOne(doc);
      } catch (e) {
        if (isDuplicateKey(e))
          throw new RuleError("That name is already used.");
        throw e;
      }
      return toRoleView(doc);
    },

    /** Renames a custom role or changes its checklist. Predefined roles are fixed. */
    async updateRole(
      id: string,
      input: { name?: string; permissions?: PermissionKey[] },
    ): Promise<RoleView> {
      await assertCan("manage_roles");
      if (isPredefinedRole(id))
        throw new RuleError("Predefined roles can't be changed.");
      return withLock("team", async () => {
        const roles = db.collection<RoleDoc>("roles");
        const current = await roles.findOne({ _id: id, orgId });
        if (!current) throw new RuleError("Role not found.");
        const $set: Partial<
          Pick<RoleDoc, "name" | "nameKey" | "permissions" | "updatedAt">
        > = { updatedAt: new Date() };
        if (input.name !== undefined) {
          const name = validRoleName(input.name);
          if (!name) throw new RuleError("Give the role a name.");
          if (PREDEFINED_NAME_KEYS.has(roleNameKey(name)))
            throw new RuleError("That name is already used.");
          $set.name = name;
          $set.nameKey = roleNameKey(name);
        }
        if (input.permissions) {
          const permissions = withPrerequisites(input.permissions);
          const losesTeam =
            current.permissions.includes("manage_team") &&
            !permissions.includes("manage_team");
          if (losesTeam && !(await teamManagerLeft({ roleId: id })))
            throw new RuleError(LAST_MANAGER);
          $set.permissions = permissions;
        }
        try {
          await roles.updateOne({ _id: id, orgId }, { $set });
        } catch (e) {
          if (isDuplicateKey(e))
            throw new RuleError("That name is already used.");
          throw e;
        }
        return toRoleView((await roles.findOne({ _id: id, orgId })) ?? current);
      });
    },

    /** Deletes a custom role. Refused while anyone still has it: move them to another role first. */
    async deleteRole(id: string): Promise<boolean> {
      await assertCan("manage_roles");
      if (isPredefinedRole(id))
        throw new RuleError("Predefined roles can't be deleted.");
      return withLock("team", async () => {
        const inUse = await memberships.countDocuments({ orgId, role: id });
        if (inUse > 0) {
          throw new RuleError(
            `${inUse} ${inUse === 1 ? "person still has" : "people still have"} this role. Move them to another role first.`,
          );
        }
        const res = await db
          .collection<RoleDoc>("roles")
          .deleteOne({ _id: id, orgId });
        return res.deletedCount === 1;
      });
    },

    // ---- Tags ----

    /** Same name in the same workspace (ignoring case) returns the existing tag. */
    async createTag(input: {
      workspaceId: string;
      name: string;
    }): Promise<Tag> {
      await assertCan("edit");
      if (!(await canSee(input.workspaceId)))
        throw new RuleError("Workspace not found");
      const same = (
        await tags
          .find({ orgId, workspaceId: input.workspaceId, deletedAt: null })
          .toArray()
      ).find((t) => t.name.toLowerCase() === input.name.toLowerCase());
      if (same) return toTag(same);
      const id = randomUUID();
      await tags.insertOne({
        _id: id,
        orgId,
        workspaceId: input.workspaceId,
        name: input.name,
        createdAt: new Date(),
        deletedAt: null,
      });
      return { id, workspaceId: input.workspaceId, name: input.name };
    },

    async deleteTag(id: string): Promise<boolean> {
      await assertCan("edit");
      const tag = await tags.findOne({ _id: id, orgId, deletedAt: null });
      if (!tag || !(await canSee(tag.workspaceId))) return false;
      const linked = await tasks
        .find(
          { orgId, tagIds: id, deletedAt: null },
          { projection: { _id: 1 } },
        )
        .toArray();
      await tasks.updateMany({ orgId, tagIds: id }, { $pull: { tagIds: id } });
      await tags.updateOne(
        { _id: id, orgId },
        { $set: { deletedAt: new Date() } },
      );
      for (const t of linked)
        await appendActivity(t._id, "tags", `removed ${tag.name}`);
      return true;
    },

    // ---- Projects ----

    async createProject(input: {
      name: string;
      color: Color;
      workspaceId: string;
    }): Promise<Project> {
      await assertCan("edit");
      if (!(await canSee(input.workspaceId)))
        throw new RuleError("Workspace not found");
      const id = randomUUID();
      await projects.insertOne({
        _id: id,
        orgId,
        workspaceId: input.workspaceId,
        name: input.name,
        color: input.color,
        createdAt: new Date(),
        deletedAt: null,
      });
      return {
        id,
        workspaceId: input.workspaceId,
        name: input.name,
        color: input.color,
      };
    },

    async updateProject(
      id: string,
      patch: Partial<{ name: string; color: Color; workspaceId: string }>,
    ): Promise<Project | null> {
      await assertCan("edit");
      const current = await projects.findOne({
        _id: id,
        orgId,
        deletedAt: null,
      });
      if (!current || !(await canSee(current.workspaceId))) return null;
      const next = { ...toProject(current), ...patch };
      if (next.workspaceId !== current.workspaceId) {
        if (!(await canSee(next.workspaceId)))
          throw new RuleError("Workspace not found");
        // Tags are per workspace, so a project with tagged tickets cannot move until those tags are removed.
        const tagged = await tasks.countDocuments({
          orgId,
          projectId: id,
          tagIds: { $exists: true, $ne: [] },
          deletedAt: null,
        });
        if (tagged)
          throw new RuleError(
            "Remove the tags from this project's tickets before moving it to another workspace",
          );
        await tasks.updateMany(
          { orgId, projectId: id },
          { $set: { workspaceId: next.workspaceId } },
        );
      }
      await projects.updateOne(
        { _id: id, orgId },
        {
          $set: {
            name: next.name,
            color: next.color,
            workspaceId: next.workspaceId,
          },
        },
      );
      return next;
    },

    async deleteProject(id: string): Promise<boolean> {
      await assertCan("edit");
      const project = await projects.findOne({
        _id: id,
        orgId,
        deletedAt: null,
      });
      if (!project || !(await canSee(project.workspaceId))) return false;
      // Its tickets stay but lose the project. They keep their workspace, so only that workspace's people still see them.
      // A ticket without a project cannot carry tags, so those links go.
      await withLock("structure", async () => {
        const remaining = await projects.countDocuments({
          orgId,
          deletedAt: null,
          workspaceId: { $in: await liveWorkspaceIds() },
        });
        if (remaining <= 1)
          throw new RuleError(
            "Keep at least one project. Create another one before deleting this one.",
          );
        await tasks.updateMany(
          { orgId, projectId: id },
          { $set: { tagIds: [], projectId: null } },
        );
        await projects.updateOne(
          { _id: id, orgId },
          { $set: { deletedAt: new Date() } },
        );
      });
      return true;
    },

    /** Used by the API to tell whether an actor may see a task (for the 404 path). */
    async canSeeTask(taskId: string): Promise<boolean> {
      const task = await tasks.findOne({ _id: taskId, orgId, deletedAt: null });
      return task !== null && (await taskVisible(task));
    },
  };
}

export type Tracker = ReturnType<typeof tracker>;
