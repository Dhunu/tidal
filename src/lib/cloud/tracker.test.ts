import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ensureIndexes } from "@/lib/cloud/mongo";
import { type Actor, hashEntry, tracker } from "@/lib/cloud/tracker";

/** Raw documents in the tests: string ids, like the app writes. */
type Doc = { _id: string; [field: string]: unknown };

/** A real MongoDB started for the test run, so the rules are tested against the same engine as Atlas. */
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

const ADMIN: Actor = {
  userId: "a1",
  orgId: "o1",
  role: "admin",
  workspaceIds: [],
};
const MEMBER: Actor = {
  userId: "m1",
  orgId: "o1",
  role: "member",
  workspaceIds: ["w1"],
};
const VIEWER: Actor = {
  userId: "v1",
  orgId: "o1",
  role: "viewer",
  workspaceIds: ["w1"],
};

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = new MongoClient(server.getUri());
  await client.connect();
  db = client.db("tidal_test");
  await ensureIndexes(db);
}, 180_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

const NOW = new Date("2026-03-01T10:00:00Z");

/** Two workspaces: w1 (Tech, with project p1) and w2 (Other, with project p2). Members: admin, member (w1), viewer (w1). */
beforeEach(async () => {
  for (const name of [
    "orgs",
    "workspaces",
    "projects",
    "tags",
    "tasks",
    "comments",
    "activity",
    "automations",
    "memberships",
    "users",
    "invites",
    "roles",
    "reports",
  ]) {
    await db.collection<Doc>(name).deleteMany({});
  }
  await db.collection<Doc>("orgs").insertOne({ _id: "o1", name: "Acme" });
  await db.collection<Doc>("workspaces").insertMany([
    {
      _id: "w1",
      orgId: "o1",
      name: "Tech",
      archivedAt: null,
      createdAt: NOW,
      deletedAt: null,
    },
    {
      _id: "w2",
      orgId: "o1",
      name: "Other",
      archivedAt: null,
      createdAt: NOW,
      deletedAt: null,
    },
  ]);
  await db.collection<Doc>("projects").insertMany([
    {
      _id: "p1",
      orgId: "o1",
      workspaceId: "w1",
      name: "App",
      color: "violet",
      createdAt: NOW,
      deletedAt: null,
    },
    {
      _id: "p2",
      orgId: "o1",
      workspaceId: "w2",
      name: "Site",
      color: "amber",
      createdAt: NOW,
      deletedAt: null,
    },
  ]);
  await db.collection<Doc>("memberships").insertMany([
    {
      _id: "a1:o1",
      orgId: "o1",
      userId: "a1",
      role: "admin",
      workspaceIds: [],
    },
    {
      _id: "m1:o1",
      orgId: "o1",
      userId: "m1",
      role: "member",
      workspaceIds: ["w1"],
    },
    {
      _id: "v1:o1",
      orgId: "o1",
      userId: "v1",
      role: "viewer",
      workspaceIds: ["w1"],
    },
    {
      _id: "g1:o1",
      orgId: "o1",
      userId: "g1",
      role: "guest",
      workspaceIds: ["w1"],
    },
  ]);
  await db.collection<Doc>("users").insertMany([
    { _id: "a1", name: "Ada", email: "ada@example.com" },
    { _id: "m1", name: "Mo", email: "mo@example.com" },
    { _id: "v1", name: "Vi" },
    { _id: "g1", name: "Gus" },
  ]);
});

const t = (actor: Actor) => tracker(db, actor);
const base = {
  notes: "",
  status: "todo" as const,
  priority: "medium" as const,
  dueDate: null,
  parentId: null,
  startDate: "2026-03-02",
  endDate: "2026-03-06",
  tagIds: [],
};

describe("what each person sees", () => {
  it("admins see every workspace; members see only theirs", async () => {
    expect((await t(ADMIN).getState()).workspaces.map((w) => w.name)).toEqual([
      "Tech",
      "Other",
    ]);
    expect((await t(MEMBER).getState()).workspaces.map((w) => w.name)).toEqual([
      "Tech",
    ]);
    expect((await t(MEMBER).getState()).projects.map((p) => p.id)).toEqual([
      "p1",
    ]);
  });

  it("members do not see tickets in workspaces they are not in", async () => {
    await t(ADMIN).createTask({ ...base, title: "secret", projectId: "p2" });
    await t(ADMIN).createTask({ ...base, title: "open", projectId: null });
    const titles = (await t(MEMBER).getState()).tasks.map((x) => x.title);
    expect(titles).toEqual(["open"]);
  });

  it("refuses a member creating a ticket in a project they cannot see", async () => {
    await expect(
      t(MEMBER).createTask({ ...base, title: "x", projectId: "p2" }),
    ).rejects.toThrow("Project not found");
  });
});

describe("tasks and the activity chain", () => {
  it("keeps a drop's position, puts new tickets on top and keeps the position through undo-style patches", async () => {
    const older = await t(ADMIN).createTask({ ...base, title: "Older", projectId: "p1" });
    const newer = await t(ADMIN).createTask({ ...base, title: "Newer", projectId: "p1" });
    // New tickets sit above everything already placed by hand.
    expect(newer.position).toBeLessThan(older.position);
    await t(ADMIN).updateTask(older.id, { status: "doing", position: 5 });
    const moved = await t(ADMIN).updateTask(older.id, { position: 2.5 });
    expect(moved?.position).toBe(2.5);
    expect(moved?.status).toBe("doing");
  });

  it("logs creation and keeps the chain intact", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Ship",
      projectId: "p1",
    });
    await t(ADMIN).updateTask(task.id, { status: "doing" });
    expect(await t(ADMIN).verifyActivity()).toMatchObject({
      intact: true,
      total: 2,
    });
    const log = await t(ADMIN).listActivity(task.id);
    expect(log.map((e) => e.kind)).toEqual(["status", "created"]);
  });

  it("detects an edited activity row", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Ship",
      projectId: "p1",
    });
    await t(ADMIN).updateTask(task.id, { status: "doing" });
    await db
      .collection<Doc>("activity")
      .updateOne({ seq: 1 }, { $set: { detail: "tampered" } });
    expect(await t(ADMIN).verifyActivity()).toMatchObject({
      intact: false,
      brokenAt: 1,
    });
  });

  it("a retried create with the same id makes no second task", async () => {
    const first = await t(ADMIN).createTask({
      ...base,
      id: "fixed-id",
      title: "Once",
      projectId: "p1",
    });
    const again = await t(ADMIN).createTask({
      ...base,
      id: "fixed-id",
      title: "Once",
      projectId: "p1",
    });
    expect(again.id).toBe(first.id);
    expect(await db.collection<Doc>("tasks").countDocuments({})).toBe(1);
  });

  it("a parent cannot be done while a subtask is open, and completedAt follows the status", async () => {
    const parent = await t(ADMIN).createTask({
      ...base,
      title: "Parent",
      projectId: "p1",
    });
    const child = await t(ADMIN).createTask({
      ...base,
      title: "Child",
      projectId: "p1",
      parentId: parent.id,
    });
    await expect(
      t(ADMIN).updateTask(parent.id, { status: "done" }),
    ).rejects.toThrow("Finish 1 open subtask before marking this done");
    await t(ADMIN).updateTask(child.id, { status: "done" });
    const done = await t(ADMIN).updateTask(parent.id, { status: "done" });
    expect(done?.completedAt).not.toBeNull();
    const reopened = await t(ADMIN).updateTask(parent.id, { status: "todo" });
    expect(reopened?.completedAt).toBeNull();
  });

  it("subtask activity shows on the parent at any depth", async () => {
    const parent = await t(ADMIN).createTask({
      ...base,
      title: "Parent",
      projectId: "p1",
    });
    const child = await t(ADMIN).createTask({
      ...base,
      title: "Child",
      projectId: "p1",
      parentId: parent.id,
    });
    await t(ADMIN).createTask({
      ...base,
      title: "Grandchild",
      projectId: "p1",
      parentId: child.id,
    });
    const titles = new Set(
      (await t(ADMIN).listActivity(parent.id)).map((e) => e.taskTitle),
    );
    expect(titles).toEqual(new Set(["Parent", "Child", "Grandchild"]));
  });

  it("deleting a task hides it, reparents its subtasks, and logs the delete", async () => {
    const parent = await t(ADMIN).createTask({
      ...base,
      title: "Parent",
      projectId: "p1",
    });
    const child = await t(ADMIN).createTask({
      ...base,
      title: "Child",
      projectId: "p1",
      parentId: parent.id,
    });
    expect(await t(ADMIN).deleteTask(parent.id)).toBe(true);
    const state = await t(ADMIN).getState();
    expect(state.tasks.map((x) => x.id)).toEqual([child.id]);
    expect(state.tasks[0].parentId).toBeNull();
    expect(
      (await t(ADMIN).listActivity()).some((e) => e.kind === "deleted"),
    ).toBe(true);
  });

  it("a viewer can read but not change anything", async () => {
    await expect(
      t(VIEWER).createTask({ ...base, title: "x", projectId: "p1" }),
    ).rejects.toThrow("cannot change tasks");
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p1",
    });
    await expect(t(VIEWER).addComment(task.id, "hi")).rejects.toThrow(
      "cannot comment.",
    );
    expect((await t(VIEWER).getState()).tasks.map((x) => x.id)).toEqual([
      task.id,
    ]);
  });
});

describe("tags", () => {
  it("only tags from the ticket's workspace can be used", async () => {
    const tagOther = await t(ADMIN).createTag({
      workspaceId: "w2",
      name: "urgent",
    });
    await expect(
      t(ADMIN).createTask({
        ...base,
        title: "x",
        projectId: "p1",
        tagIds: [tagOther.id],
      }),
    ).rejects.toThrow("A tag does not belong to this ticket's workspace");
  });

  it("a tag with no project is refused", async () => {
    const tag = await t(ADMIN).createTag({ workspaceId: "w1", name: "bug" });
    await expect(
      t(ADMIN).createTask({
        ...base,
        title: "x",
        projectId: null,
        tagIds: [tag.id],
      }),
    ).rejects.toThrow("Add the ticket to a project before tagging it");
  });

  it("the same name in one workspace returns the existing tag", async () => {
    const a = await t(ADMIN).createTag({ workspaceId: "w1", name: "Bug" });
    const b = await t(ADMIN).createTag({ workspaceId: "w1", name: "bug" });
    expect(b.id).toBe(a.id);
  });

  it("changing tags logs once, with the names", async () => {
    const tag = await t(ADMIN).createTag({ workspaceId: "w1", name: "bug" });
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p1",
    });
    await t(ADMIN).updateTask(task.id, { tagIds: [tag.id] });
    await t(ADMIN).updateTask(task.id, { tagIds: [tag.id] });
    const tagLogs = (await t(ADMIN).listActivity(task.id)).filter(
      (e) => e.kind === "tags",
    );
    expect(tagLogs.map((e) => e.detail)).toEqual(["bug"]);
  });

  it("deleting a tag removes it from tickets and says so", async () => {
    const tag = await t(ADMIN).createTag({ workspaceId: "w1", name: "bug" });
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p1",
      tagIds: [tag.id],
    });
    expect(await t(ADMIN).deleteTag(tag.id)).toBe(true);
    expect(
      (await t(ADMIN).getState()).tasks.find((x) => x.id === task.id)?.tagIds,
    ).toEqual([]);
    expect(
      (await t(ADMIN).listActivity(task.id)).some(
        (e) => e.detail === "removed bug",
      ),
    ).toBe(true);
  });
});

describe("projects and workspaces", () => {
  it("a project with tagged tickets cannot move; untagged projects move with their tickets", async () => {
    const tag = await t(ADMIN).createTag({ workspaceId: "w1", name: "bug" });
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p1",
      tagIds: [tag.id],
    });
    await expect(
      t(ADMIN).updateProject("p1", { workspaceId: "w2" }),
    ).rejects.toThrow("Remove the tags");
    await t(ADMIN).updateTask(task.id, { tagIds: [] });
    const moved = await t(ADMIN).updateProject("p1", { workspaceId: "w2" });
    expect(moved?.workspaceId).toBe("w2");
    expect(
      (await db.collection<Doc>("tasks").findOne({ _id: task.id }))
        ?.workspaceId,
    ).toBe("w2");
  });

  it("deleting a project keeps its tickets without a project", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p1",
    });
    expect(await t(ADMIN).deleteProject("p1")).toBe(true);
    expect(
      (await t(ADMIN).getState()).tasks.find((x) => x.id === task.id)
        ?.projectId,
    ).toBeNull();
  });

  it("only admins create workspaces or change members", async () => {
    await expect(t(MEMBER).createWorkspace("Nope")).rejects.toThrow(
      "Your role cannot change workspaces.",
    );
    await expect(t(MEMBER).addWorkspaceMember("w2", "m1")).rejects.toThrow(
      "Your role cannot manage the team.",
    );
  });

  it("adding a member gives them the workspace; an unknown person is refused", async () => {
    await db
      .collection<Doc>("memberships")
      .insertOne({
        _id: "x1:o1",
        orgId: "o1",
        userId: "x1",
        role: "member",
        workspaceIds: [],
      });
    expect(await t(ADMIN).addWorkspaceMember("w2", "x1")).toBe(true);
    await expect(t(ADMIN).addWorkspaceMember("w2", "nobody")).rejects.toThrow(
      "User not found",
    );
    const x1: Actor = {
      userId: "x1",
      orgId: "o1",
      role: "member",
      workspaceIds: ["w2"],
    };
    expect((await t(x1).getState()).workspaces.map((w) => w.name)).toEqual([
      "Other",
    ]);
  });

  it("archive hides a workspace from members, shows the open tickets, and restore brings it back", async () => {
    await t(ADMIN).createTask({ ...base, title: "open", projectId: "p1" });
    const summary = await t(ADMIN).workspaceArchiveSummary("w1");
    expect(summary).toMatchObject({ name: "Tech", openTickets: 1 });
    expect(await t(ADMIN).setWorkspaceArchived("w1", true)).toBe(true);
    expect((await t(MEMBER).getState()).workspaces).toEqual([]);
    expect((await t(ADMIN).getState()).projects.map((p) => p.id)).toEqual([
      "p2",
    ]);
    await expect(t(MEMBER).setWorkspaceArchived("w1", false)).rejects.toThrow(
      "Your role cannot change workspaces.",
    );
    expect(await t(ADMIN).setWorkspaceArchived("w1", false)).toBe(true);
    expect((await t(MEMBER).getState()).workspaces.map((w) => w.name)).toEqual([
      "Tech",
    ]);
  });

  it("a member cannot read the archive summary", async () => {
    expect(await t(MEMBER).workspaceArchiveSummary("w1")).toBeNull();
  });
});

describe("comments and automations", () => {
  it("comments are logged and hidden from people who cannot see the ticket", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "x",
      projectId: "p2",
    });
    expect(await t(MEMBER).addComment(task.id, "hello")).toBeNull();
    const mine = await t(ADMIN).addComment(task.id, "hello");
    expect(mine?.body).toBe("hello");
    expect((await t(ADMIN).listComments(task.id)).map((c) => c.body)).toEqual([
      "hello",
    ]);
    expect((await t(ADMIN).listActivity(task.id))[0].kind).toBe("comment");
  });

  it("automations are created, listed and removed", async () => {
    const rule = await t(ADMIN).createAutomation(
      "done",
      "https://example.com/hook",
    );
    expect((await t(ADMIN).listAutomations()).map((a) => a.id)).toEqual([
      rule.id,
    ]);
    expect(await t(ADMIN).deleteAutomation(rule.id)).toBe(true);
    expect(await t(ADMIN).listAutomations()).toEqual([]);
  });
});

describe("every organisation keeps one workspace and one project", () => {
  it("the last live workspace cannot be archived", async () => {
    expect(await t(ADMIN).setWorkspaceArchived("w1", true)).toBe(true);
    await expect(t(ADMIN).setWorkspaceArchived("w2", true)).rejects.toThrow(
      "Keep at least one workspace",
    );
    expect(
      (await t(ADMIN).getState()).workspaces
        .filter((w) => !w.archivedAt)
        .map((w) => w.id),
    ).toEqual(["w2"]);
  });

  it("the last live project cannot be deleted", async () => {
    expect(await t(ADMIN).deleteProject("p1")).toBe(true);
    await expect(t(ADMIN).deleteProject("p2")).rejects.toThrow(
      "Keep at least one project",
    );
    expect((await t(ADMIN).getState()).projects.map((p) => p.id)).toEqual([
      "p2",
    ]);
  });
});

describe("roles and the team", () => {
  const GUEST: Actor = {
    userId: "g1",
    orgId: "o1",
    role: "guest",
    workspaceIds: ["w1"],
  };

  it("a guest can comment but cannot change tasks", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Shared",
      projectId: "p1",
    });
    expect(await t(GUEST).addComment(task.id, "looks good")).not.toBeNull();
    await expect(
      t(GUEST).createTask({ ...base, title: "x", projectId: "p1" }),
    ).rejects.toThrow("cannot change tasks");
  });

  it("only admins see emails, invites and the workspace list", async () => {
    await db
      .collection<Doc>("invites")
      .insertOne({
        _id: "inv1",
        orgId: "o1",
        email: "new@example.com",
        role: "member",
        createdAt: NOW,
        expiresAt: new Date("2099-01-01"),
        usedAt: null,
      });
    const asAdmin = await t(ADMIN).team();
    expect(asAdmin.people.find((p) => p.id === "m1")?.email).toBe(
      "mo@example.com",
    );
    expect(asAdmin.invites.map((i) => i.email)).toEqual(["new@example.com"]);
    expect(asAdmin.workspaces.map((w) => w.name)).toEqual(["Tech", "Other"]);
    const asMember = await t(MEMBER).team();
    expect(asMember.people.map((p) => p.role).sort()).toEqual([
      "admin",
      "guest",
      "member",
      "viewer",
    ]);
    expect(asMember.people.every((p) => p.email === null)).toBe(true);
    expect(asMember.invites).toEqual([]);
    expect(asMember.people.find((p) => p.id === "m1")?.isYou).toBe(true);
  });

  it("only admins can change people", async () => {
    await expect(t(MEMBER).setMember("v1", { role: "member" })).rejects.toThrow(
      "Your role cannot manage the team.",
    );
    expect(await t(ADMIN).setMember("v1", { role: "member" })).toBe(true);
    const row = await db
      .collection<Doc>("memberships")
      .findOne({ _id: "v1:o1" });
    expect(row?.role).toBe("member");
  });

  it("never lets an admin lower their own role", async () => {
    await expect(t(ADMIN).setMember("a1", { role: "member" })).rejects.toThrow(
      "lower your own role",
    );
  });

  it("only one admin: a second admin is refused, and the admin hands it over in one step", async () => {
    await expect(t(ADMIN).setMember("m1", { role: "admin" })).rejects.toThrow(
      "Only one person can be admin",
    );
    await expect(t(MEMBER).transferAdmin("v1")).rejects.toThrow(
      "Only the admin can hand over admin.",
    );
    expect(await t(ADMIN).transferAdmin("m1")).toBe(true);
    const admins = await db
      .collection<Doc>("memberships")
      .find({ orgId: "o1", role: "admin" })
      .toArray();
    expect(admins.map((m) => m._id)).toEqual(["m1:o1"]);
    // The old admin is now a member, so a stale admin session cannot hand it over again.
    await expect(t(ADMIN).transferAdmin("v1")).rejects.toThrow(
      "Only the admin can hand over admin.",
    );
  });

  it("drops workspace ids that are not live in this organisation", async () => {
    await t(ADMIN).setMember("g1", { workspaceIds: ["w2", "missing"] });
    const row = await db
      .collection<Doc>("memberships")
      .findOne({ _id: "g1:o1" });
    expect(row?.workspaceIds).toEqual(["w2"]);
  });

  it("removing someone ends their membership; you cannot remove yourself", async () => {
    await expect(t(ADMIN).removeMember("a1")).rejects.toThrow(
      "You can't remove yourself.",
    );
    expect(await t(ADMIN).removeMember("v1")).toBe(true);
    expect(
      await db.collection<Doc>("memberships").findOne({ _id: "v1:o1" }),
    ).toBeNull();
    expect(await t(ADMIN).removeMember("v1")).toBe(false);
  });

  it("revoking an invite removes it from the pending list", async () => {
    await db
      .collection<Doc>("invites")
      .insertOne({
        _id: "inv2",
        orgId: "o1",
        email: "x@example.com",
        role: "viewer",
        createdAt: NOW,
        expiresAt: new Date("2099-01-01"),
        usedAt: null,
      });
    expect(await t(ADMIN).revokeInvite("inv2")).toBe(true);
    expect((await t(ADMIN).team()).invites).toEqual([]);
    await expect(t(MEMBER).revokeInvite("inv2")).rejects.toThrow(
      "Your role cannot manage the team.",
    );
  });
});

describe("user emails", () => {
  it("allows many users without an email, but never two with the same email", async () => {
    await db
      .collection<Doc>("users")
      .insertMany([{ _id: "noemail1" }, { _id: "noemail2", email: null }]);
    await expect(
      db
        .collection<Doc>("users")
        .insertOne({ _id: "dup", email: "ada@example.com" }),
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("review fixes: visibility, admin-only automations, last admin, removal", () => {
  const GUEST: Actor = {
    userId: "g1",
    orgId: "o1",
    role: "guest",
    workspaceIds: ["w1"],
  };

  it("a retried create does not reveal a ticket from a workspace the actor cannot see", async () => {
    const secret = await t(ADMIN).createTask({
      ...base,
      title: "secret notes",
      projectId: "p2",
      id: "hidden1",
    });
    expect(secret.id).toBe("hidden1");
    await expect(
      t(MEMBER).createTask({
        ...base,
        title: "x",
        projectId: "p1",
        id: "hidden1",
      }),
    ).rejects.toThrow("already used");
  });

  it("a parent ticket must be visible to the actor", async () => {
    const hidden = await t(ADMIN).createTask({
      ...base,
      title: "hidden parent",
      projectId: "p2",
    });
    await expect(
      t(MEMBER).createTask({
        ...base,
        title: "child",
        projectId: "p1",
        parentId: hidden.id,
      }),
    ).rejects.toThrow("Parent ticket not found");
  });

  it("activity for a visible task does not include a subtask in a hidden project", async () => {
    const parent = await t(ADMIN).createTask({
      ...base,
      title: "parent",
      projectId: "p1",
    });
    const child = await t(ADMIN).createTask({
      ...base,
      title: "child",
      projectId: "p1",
      parentId: parent.id,
    });
    await t(ADMIN).updateTask(child.id, { projectId: "p2" });
    const seen = await t(MEMBER).listActivity(parent.id);
    expect(seen.some((e) => e.taskId === child.id)).toBe(false);
  });

  it("only admins can see or change automations", async () => {
    await expect(t(MEMBER).listAutomations()).rejects.toThrow(
      "Your role cannot manage automations.",
    );
    await expect(
      t(GUEST).createAutomation("done", "https://example.com/hook"),
    ).rejects.toThrow("Your role cannot manage automations.");
    expect(
      await t(ADMIN).createAutomation("done", "https://example.com/hook"),
    ).toMatchObject({ status: "done" });
  });

  it("two admins removing each other cannot leave the organisation without one", async () => {
    await db
      .collection<Doc>("memberships")
      .insertOne({
        _id: "a2:o1",
        orgId: "o1",
        userId: "a2",
        role: "admin",
        workspaceIds: [],
      });
    const A2: Actor = {
      userId: "a2",
      orgId: "o1",
      role: "admin",
      workspaceIds: [],
    };
    await Promise.allSettled([
      t(ADMIN).removeMember("a2"),
      t(A2).removeMember("a1"),
    ]);
    const admins = await db
      .collection<Doc>("memberships")
      .countDocuments({ orgId: "o1", role: "admin" });
    expect(admins).toBeGreaterThanOrEqual(1);
  });

  it("only the fields sent are written, so an access change cannot undo a role change", async () => {
    await t(ADMIN).setMember("m1", { role: "guest" });
    await t(ADMIN).setMember("m1", { workspaceIds: ["w2"] });
    const row = await db
      .collection<Doc>("memberships")
      .findOne({ _id: "m1:o1" });
    expect(row).toMatchObject({ role: "guest", workspaceIds: ["w2"] });
  });

  it("non-admins do not see other people's workspace assignments", async () => {
    const people = (await t(MEMBER).team()).people;
    expect(people.find((p) => p.id === "v1")?.workspaceIds).toEqual([]);
    expect(people.find((p) => p.id === "m1")?.workspaceIds).toEqual(["w1"]);
  });

  it("removing someone ends their sessions and cancels their pending invites", async () => {
    await db
      .collection<Doc>("sessions")
      .insertOne({ _id: "s-v1", userId: "v1", orgId: "o1" });
    await db
      .collection<Doc>("invites")
      .insertOne({
        _id: "inv-v1",
        orgId: "o1",
        email: "x",
        role: "member",
        createdAt: NOW,
        expiresAt: new Date("2099-01-01"),
        usedAt: null,
      });
    await db
      .collection<Doc>("users")
      .updateOne({ _id: "v1" }, { $set: { email: "vi@example.com" } });
    await db
      .collection<Doc>("invites")
      .updateOne({ _id: "inv-v1" }, { $set: { email: "vi@example.com" } });
    await t(ADMIN).removeMember("v1");
    expect(
      await db.collection<Doc>("sessions").findOne({ _id: "s-v1" }),
    ).toBeNull();
    expect(
      await db.collection<Doc>("invites").findOne({ _id: "inv-v1" }),
    ).toBeNull();
  });
});

describe("review round 2: deleted projects and webhook lines", () => {
  it("tickets from a deleted project stay with their workspace", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Tech only",
      projectId: "p1",
    });
    await t(ADMIN).deleteProject("p1");
    const w2Member: Actor = {
      userId: "x",
      orgId: "o1",
      role: "member",
      workspaceIds: ["w2"],
    };
    expect((await t(w2Member).getState()).tasks.map((x) => x.id)).not.toContain(
      task.id,
    );
    expect((await t(MEMBER).getState()).tasks.map((x) => x.id)).toContain(
      task.id,
    );
  });

  it("members see that a webhook ran, not the URL it called", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Hooked",
      projectId: "p1",
    });
    await db.collection<Doc>("activity").insertOne({
      _id: "hook-1",
      orgId: "o1",
      seq: 9999,
      at: NOW.toISOString(),
      taskId: task.id,
      kind: "webhook",
      detail: "200 https://hooks.example.com/secret-path",
      prevHash: "x",
      hash: "y",
    });
    const asMember = (await t(MEMBER).listActivity(task.id)).find(
      (e) => e.kind === "webhook",
    );
    const asAdmin = (await t(ADMIN).listActivity(task.id)).find(
      (e) => e.kind === "webhook",
    );
    expect(asMember?.detail).toBe("webhook call");
    expect(asAdmin?.detail).toContain("secret-path");
  });
});

describe("predefined and custom roles", () => {
  const seedRole = (id: string, name: string, permissions: string[]) =>
    db
      .collection<Doc>("roles")
      .insertOne({
        _id: id,
        orgId: "o1",
        name,
        nameKey: name.toLowerCase(),
        permissions,
        createdAt: NOW,
        updatedAt: NOW,
      });
  const HR: Actor = {
    userId: "h1",
    orgId: "o1",
    role: "role-hr",
    workspaceIds: [],
  };

  it("a custom role sees every workspace only when it has see-all", async () => {
    await seedRole("role-all", "Auditors", ["read", "see_all_workspaces"]);
    await seedRole("role-some", "Pickers", ["read"]);
    const auditor: Actor = {
      userId: "x1",
      orgId: "o1",
      role: "role-all",
      workspaceIds: [],
    };
    const picker: Actor = {
      userId: "x2",
      orgId: "o1",
      role: "role-some",
      workspaceIds: ["w2"],
    };
    expect((await t(auditor).getState()).workspaces.map((w) => w.name)).toEqual(
      ["Tech", "Other"],
    );
    expect((await t(picker).getState()).workspaces.map((w) => w.name)).toEqual([
      "Other",
    ]);
  });

  it("a custom role changes tasks only with the edit permission", async () => {
    await seedRole("role-editor", "Editors", ["read", "comment", "edit"]);
    await seedRole("role-reader", "Readers", ["read", "comment"]);
    const editor: Actor = {
      userId: "x3",
      orgId: "o1",
      role: "role-editor",
      workspaceIds: ["w1"],
    };
    const reader: Actor = {
      userId: "x4",
      orgId: "o1",
      role: "role-reader",
      workspaceIds: ["w1"],
    };
    expect(
      await t(editor).createTask({ ...base, title: "ok", projectId: "p1" }),
    ).toMatchObject({ title: "ok" });
    await expect(
      t(reader).createTask({ ...base, title: "no", projectId: "p1" }),
    ).rejects.toThrow("Your role cannot change tasks");
    await expect(t(editor).listAutomations()).rejects.toThrow(
      "Your role cannot manage automations.",
    );
  });

  it("a role with manage-team can change people, and sees emails; without it sees neither", async () => {
    await seedRole("role-hr", "HR", ["read", "manage_team"]);
    expect(await t(HR).setMember("m1", { role: "guest" })).toBe(true);
    expect((await t(HR).team()).people.find((p) => p.id === "a1")?.email).toBe(
      "ada@example.com",
    );
    expect(
      (await t(MEMBER).team()).people.find((p) => p.id === "a1")?.email,
    ).toBeNull();
  });

  it("team() lists predefined roles first, then custom roles by name", async () => {
    await seedRole("role-zed", "Zed", ["read"]);
    await seedRole("role-amy", "Amy", ["read"]);
    const roles = (await t(ADMIN).team()).roles;
    expect(roles.map((r) => r.name)).toEqual([
      "Admin",
      "Manager",
      "Member",
      "Guest",
      "Viewer",
      "Amy",
      "Zed",
    ]);
    expect(roles.find((r) => r.id === "admin")?.permissions).toContain(
      "manage_roles",
    );
  });

  it("refuses to give someone a role that does not exist", async () => {
    await expect(
      t(ADMIN).setMember("m1", { role: "role-gone" }),
    ).rejects.toThrow("That role doesn't exist.");
  });

  it("creates a custom role with its prerequisites added, and refuses a name already used", async () => {
    const role = await t(ADMIN).createRole({
      name: "  Ops  ",
      permissions: ["manage_roles"],
    });
    expect(role).toMatchObject({ name: "Ops", predefined: false });
    expect(role.permissions).toEqual(["read", "manage_team", "manage_roles"]);
    await expect(
      t(ADMIN).createRole({ name: "OPS", permissions: ["read"] }),
    ).rejects.toThrow("That name is already used.");
    await expect(
      t(ADMIN).createRole({ name: "member", permissions: ["read"] }),
    ).rejects.toThrow("That name is already used.");
  });

  it("only people with manage-roles can create, change or delete roles", async () => {
    await expect(
      t(MEMBER).createRole({ name: "Nope", permissions: ["read"] }),
    ).rejects.toThrow("Your role cannot manage roles.");
    const role = await t(ADMIN).createRole({
      name: "Temp",
      permissions: ["read"],
    });
    await expect(
      t(MEMBER).updateRole(role.id, { name: "Mine" }),
    ).rejects.toThrow("Your role cannot manage roles.");
    await expect(t(MEMBER).deleteRole(role.id)).rejects.toThrow(
      "Your role cannot manage roles.",
    );
  });

  it("predefined roles cannot be changed or deleted", async () => {
    await expect(
      t(ADMIN).updateRole("admin", { permissions: ["read"] }),
    ).rejects.toThrow("Predefined roles can't be changed.");
    await expect(t(ADMIN).deleteRole("viewer")).rejects.toThrow(
      "Predefined roles can't be deleted.",
    );
  });

  it("renames and re-permits a custom role; members of it see the change at once", async () => {
    const role = await t(ADMIN).createRole({
      name: "Reviewers",
      permissions: ["read"],
    });
    await db
      .collection<Doc>("memberships")
      .updateOne({ _id: "m1:o1" }, { $set: { role: role.id } });
    const reviewer: Actor = {
      userId: "m1",
      orgId: "o1",
      role: role.id,
      workspaceIds: ["w1"],
    };
    await expect(
      t(reviewer).createTask({ ...base, title: "x", projectId: "p1" }),
    ).rejects.toThrow("Your role cannot change tasks");
    const updated = await t(ADMIN).updateRole(role.id, {
      name: "Reviewers",
      permissions: ["read", "edit"],
    });
    expect(updated.permissions).toEqual(["read", "edit"]);
    expect(
      await t(reviewer).createTask({ ...base, title: "x", projectId: "p1" }),
    ).toMatchObject({ title: "x" });
  });

  it("a role cannot be deleted while people still have it", async () => {
    const role = await t(ADMIN).createRole({
      name: "Busy",
      permissions: ["read"],
    });
    await db
      .collection<Doc>("memberships")
      .updateOne({ _id: "m1:o1" }, { $set: { role: role.id } });
    await expect(t(ADMIN).deleteRole(role.id)).rejects.toThrow(
      "1 person still has this role.",
    );
    await db
      .collection<Doc>("memberships")
      .updateOne({ _id: "m1:o1" }, { $set: { role: "member" } });
    expect(await t(ADMIN).deleteRole(role.id)).toBe(true);
  });

  it("the last role that can manage the team cannot lose that permission", async () => {
    await seedRole("role-hr", "HR", ["read", "manage_team", "manage_roles"]);
    await db
      .collection<Doc>("memberships")
      .updateOne({ _id: "a1:o1" }, { $set: { role: "role-hr" } });
    const onlyManager: Actor = {
      userId: "a1",
      orgId: "o1",
      role: "role-hr",
      workspaceIds: [],
    };
    await expect(
      t(onlyManager).updateRole("role-hr", { permissions: ["read"] }),
    ).rejects.toThrow("Keep at least one role that can manage the team.");
    expect(
      (await db.collection<Doc>("roles").findOne({ _id: "role-hr" }))
        ?.permissions,
    ).toContain("manage_team");
  });
});

describe("who changed what", () => {
  it("every ticket change and comment records the member who made it", async () => {
    const id = (
      await t(ADMIN).createTask({
        ...base,
        title: "Pay invoice",
        projectId: "p1",
      })
    ).id;
    await t(MEMBER).updateTask(id, { status: "doing" });
    await t(MEMBER).addComment(id, "on it");
    const entries = await t(ADMIN).listActivity(id);
    expect(entries.find((e) => e.kind === "status")).toMatchObject({
      actorId: "m1",
      actorName: "Mo",
    });
    expect(entries.find((e) => e.kind === "created")).toMatchObject({
      actorId: "a1",
      actorName: "Ada",
    });
    expect(entries.find((e) => e.kind === "comment")).toMatchObject({
      actorId: "m1",
      actorName: "Mo",
    });
  });

  it("comments show their author", async () => {
    const id = (
      await t(ADMIN).createTask({ ...base, title: "Review", projectId: "p1" })
    ).id;
    const posted = await t(MEMBER).addComment(id, "looks good");
    expect(posted).toMatchObject({ authorId: "m1", authorName: "Mo" });
    expect(await t(ADMIN).listComments(id)).toEqual([
      expect.objectContaining({ body: "looks good", authorName: "Mo" }),
    ]);
  });

  it("entries from before actors were recorded still verify, next to new ones", async () => {
    const id = (
      await t(ADMIN).createTask({ ...base, title: "Old link", projectId: "p1" })
    ).id;
    const last = await db
      .collection<Doc>("activity")
      .find({})
      .sort({ seq: -1 })
      .limit(1)
      .next();
    const prev = String(last?.hash ?? "");
    const legacyId = "legacy-1";
    const at = new Date().toISOString();
    await db.collection<Doc>("activity").insertOne({
      _id: legacyId,
      orgId: "o1",
      seq: Number(last?.seq ?? 0) + 1,
      at,
      taskId: id,
      kind: "updated",
      detail: "title",
      prevHash: prev,
      hash: hashEntry(prev, legacyId, at, id, "updated", "title"),
    });
    await t(MEMBER).addComment(id, "after the old entry");
    expect(await t(ADMIN).verifyActivity()).toMatchObject({ intact: true });
  });
});

describe("reporting a comment", () => {
  it("a member who can see the ticket reports a comment once; a second report adds nothing", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Thread",
      projectId: "p1",
    });
    const comment = await t(ADMIN).addComment(task.id, "Shut up, nobody asked");
    const first = await t(MEMBER).reportComment(
      comment!.id,
      "abuse",
      "Rude to the team",
    );
    const again = await t(MEMBER).reportComment(
      comment!.id,
      "abuse",
      "Still rude",
    );
    expect(first).not.toBeNull();
    expect(again).toEqual(first);
    const rows = await db.collection<Doc>("reports").find({}).toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "open",
      source: "member",
      reason: "abuse",
      authorId: "a1",
      reporterId: "m1",
      body: "Shut up, nobody asked",
      orgId: "o1",
    });
  });

  it("refuses to report your own comment", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Mine",
      projectId: "p1",
    });
    const comment = await t(MEMBER).addComment(task.id, "my own words");
    await expect(
      t(MEMBER).reportComment(comment!.id, "spam", ""),
    ).rejects.toThrow("can't report your own comment");
  });

  it("someone who cannot see the ticket gets nothing back, so a hidden comment is not confirmed", async () => {
    // p2 is in workspace w2, which the member is not in.
    const task = await t(ADMIN).createTask({
      ...base,
      title: "Hidden",
      projectId: "p2",
    });
    const comment = await t(ADMIN).addComment(task.id, "private");
    expect(await t(MEMBER).reportComment(comment!.id, "spam", "")).toBeNull();
    expect(await db.collection<Doc>("reports").countDocuments({})).toBe(0);
  });
});

describe("dates and periods", () => {
  it("a ticket ends on or after the day it starts, on create and on edit", async () => {
    await expect(
      t(ADMIN).createTask({
        ...base,
        title: "x",
        projectId: "p1",
        startDate: "2026-03-10",
        endDate: "2026-03-09",
      }),
    ).rejects.toThrow("end date is before");
    const task = await t(ADMIN).createTask({
      ...base,
      title: "y",
      projectId: "p1",
    });
    await expect(
      t(ADMIN).updateTask(task.id, { endDate: "2026-03-01" }),
    ).rejects.toThrow("end date is before");
    await expect(
      t(ADMIN).updateTask(task.id, { startDate: "2026-03-09" }),
    ).rejects.toThrow("end date is before");
  });

  it("a new ticket starts today and ends on the same day when no dates are given", async () => {
    const task = await t(ADMIN).createTask({
      ...base,
      title: "z",
      projectId: "p1",
      startDate: undefined,
      endDate: undefined,
    });
    expect(task.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(task.endDate).toBe(task.startDate);
  });

  it("old tickets without dates read as starting on the day they were made and ending on their due date", async () => {
    await db.collection<Doc>("tasks").insertOne({
      _id: "old1",
      orgId: "o1",
      workspaceId: "w1",
      projectId: "p1",
      parentId: null,
      title: "Old",
      notes: "",
      status: "todo",
      priority: "medium",
      dueDate: "2026-02-20",
      period: "2026-02",
      tagIds: [],
      createdAt: new Date("2026-02-10T09:00:00Z"),
      updatedAt: NOW,
      completedAt: null,
      deletedAt: null,
    });
    const old = (await t(ADMIN).getState()).tasks.find((x) => x.id === "old1");
    expect(old).toMatchObject({
      startDate: "2026-02-10",
      endDate: "2026-02-20",
    });
  });

  it("workspaces repeat monthly until an admin picks a rule", async () => {
    const state = await t(ADMIN).getState();
    expect(state.workspaces.find((w) => w.id === "w1")?.periodRule).toEqual({
      kind: "month",
      sprintDays: 14,
      sprintStart: null,
    });
  });

  it("only admins change how a workspace repeats, and a sprint rule needs a valid length", async () => {
    const rule = {
      kind: "sprint" as const,
      sprintDays: 14,
      sprintStart: "2026-01-05",
    };
    await expect(t(MEMBER).setPeriodRule("w1", rule)).rejects.toThrow();
    const saved = await t(ADMIN).setPeriodRule("w1", rule);
    expect(saved?.periodRule).toEqual(rule);
    await expect(
      t(ADMIN).setPeriodRule("w1", { ...rule, sprintDays: 3 }),
    ).rejects.toThrow("Sprints are 7 to 60 days");
  });

  it("custom periods are stored per workspace, listed in the state, and can be removed", async () => {
    const period = await t(ADMIN).createPeriod("w1", {
      name: "Launch push",
      startDate: "2026-03-01",
      endDate: "2026-03-15",
    });
    expect(period).toMatchObject({ name: "Launch push" });
    const listed = (await t(ADMIN).getState()).periods;
    expect(listed).toEqual([
      expect.objectContaining({
        id: period!.id,
        workspaceId: "w1",
        name: "Launch push",
      }),
    ]);
    await expect(
      t(MEMBER).createPeriod("w1", {
        name: "x",
        startDate: "2026-03-01",
        endDate: "2026-03-02",
      }),
    ).rejects.toThrow();
    expect(await t(ADMIN).deletePeriod(period!.id)).toBe(true);
    expect((await t(ADMIN).getState()).periods).toEqual([]);
  });
});

describe("assignees", () => {
  it("a member can be assigned, a guest or viewer cannot, and each change is logged", async () => {
    await expect(
      t(ADMIN).createTask({ ...base, title: "g", projectId: "p1", assigneeId: "g1" }),
    ).rejects.toThrow("Only admins and members");
    await expect(
      t(ADMIN).createTask({ ...base, title: "v", projectId: "p1", assigneeId: "v1" }),
    ).rejects.toThrow("Only admins and members");
    const task = await t(ADMIN).createTask({ ...base, title: "a", projectId: "p1", assigneeId: "m1" });
    expect(task.assigneeId).toBe("m1");
    const moved = await t(ADMIN).updateTask(task.id, { assigneeId: null });
    expect(moved?.assigneeId).toBeNull();
    const entries = (await t(ADMIN).listActivity(task.id)).filter((e) => e.kind === "assigned");
    expect(entries.map((e) => e.detail)).toEqual(["nobody", "Mo"]);
  });

  it("the state lists only admins and members as people to assign", async () => {
    const state = await t(ADMIN).getState();
    expect(state.people.map((p) => p.id).sort()).toEqual(["a1", "m1"]);
  });
});
