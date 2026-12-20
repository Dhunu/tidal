import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { chainIntact, hashesIntact, readSqlite, toAtlas } from "@/lib/cloud/migrate";

function sqliteFixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE orgs (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE workspaces (id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, archived_at TEXT);
    CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, created_at TEXT NOT NULL, workspace_id TEXT);
    CREATE TABLE tags (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE tasks (id TEXT PRIMARY KEY, project_id TEXT, title TEXT NOT NULL, notes TEXT NOT NULL, status TEXT NOT NULL, priority TEXT NOT NULL, due_date TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT, parent_id TEXT, period TEXT NOT NULL);
    CREATE TABLE task_tags (task_id TEXT NOT NULL, tag_id TEXT NOT NULL);
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE workspace_members (workspace_id TEXT NOT NULL, user_id TEXT NOT NULL);
    CREATE TABLE comments (id TEXT PRIMARY KEY, task_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE activity (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL, task_id TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE automations (id TEXT PRIMARY KEY, status TEXT NOT NULL, url TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO orgs VALUES ('org-1', 'Acme', '2026-01-01 09:00:00');
    INSERT INTO workspaces VALUES ('ws-1', 'org-1', 'Tech Team', '2026-01-01 09:00:00', NULL);
    INSERT INTO projects VALUES ('p-1', 'acme-v2', 'violet', '2026-01-01 09:00:00', 'ws-1');
    INSERT INTO tags VALUES ('t-1', 'ws-1', 'bug', '2026-01-01 09:00:00');
    INSERT INTO tasks VALUES ('k-1', 'p-1', 'Ship', 'notes', 'doing', 'high', '2026-03-05', '2026-01-02 10:00:00', '2026-01-03 10:00:00', NULL, NULL, 'Sprint 1');
    INSERT INTO tasks VALUES ('k-2', NULL, 'Loose', '', 'todo', 'medium', NULL, '2026-01-02 10:00:00', '2026-01-02 10:00:00', NULL, 'k-1', '');
    INSERT INTO task_tags VALUES ('k-1', 't-1');
    INSERT INTO users VALUES ('u-1', 'You', 'admin', '2026-01-01 09:00:00');
    INSERT INTO users VALUES ('u-2', 'Sam', 'member', '2026-01-01 09:00:00');
    INSERT INTO workspace_members VALUES ('ws-1', 'u-2');
    INSERT INTO comments VALUES ('c-1', 'k-1', 'hello', '2026-01-02 11:00:00');
    INSERT INTO activity (id, at, task_id, kind, detail, prev_hash, hash) VALUES ('a-1', '2026-01-02T10:00:00.000Z', 'k-1', 'create', '{}', 'GENESIS', 'h1');
    INSERT INTO activity (id, at, task_id, kind, detail, prev_hash, hash) VALUES ('a-2', '2026-01-02T10:05:00.000Z', 'k-1', 'status', '{}', 'h1', 'h2');
    INSERT INTO automations VALUES ('au-1', 'active', 'https://example.com/hook', '2026-01-01 09:00:00');
  `);
  return db;
}

describe("toAtlas", () => {
  const docs = toAtlas(readSqlite(sqliteFixture()), { adminEmail: "owner@example.com" });

  it("keeps the SQLite ids so re-runs update instead of duplicating", () => {
    expect(docs.tasks.map((t) => t._id)).toEqual(["k-1", "k-2"]);
    expect(docs.workspaces[0]._id).toBe("ws-1");
  });

  it("marks the migrated org as an organisation", () => {
    expect(docs.orgs[0]).toMatchObject({ _id: "org-1", name: "Acme", kind: "organisation" });
  });

  it("puts every document under the one org", () => {
    for (const list of Object.values(docs)) for (const d of list) expect(d.orgId).toBe("org-1");
    expect(docs.tasks.every((t) => t.orgId === "org-1")).toBe(true);
    expect(docs.comments[0].orgId).toBe("org-1");
  });

  it("attaches tag ids to their task and the workspace from its project", () => {
    const first = docs.tasks.find((t) => t._id === "k-1")!;
    expect(first.tagIds).toEqual(["t-1"]);
    expect(first.workspaceId).toBe("ws-1");
    expect(first.dueDate).toBe("2026-03-05");
    expect(docs.tasks.find((t) => t._id === "k-2")!.workspaceId).toBeNull();
  });

  it("turns SQLite timestamps into dates", () => {
    const first = docs.tasks.find((t) => t._id === "k-1")!;
    expect(first.createdAt).toEqual(new Date("2026-01-02T10:00:00Z"));
    expect(first.deletedAt).toBeNull();
  });

  it("makes the local admin the owner account, claimable with a password", () => {
    const admin = docs.users.find((u) => u._id === "u-1")!;
    expect(admin.email).toBe("owner@example.com");
    expect(admin.passwordHash).toBeNull();
    expect(admin.claimable).toBe(true);
    const sam = docs.users.find((u) => u._id === "u-2")!;
    expect(sam.email).toBeNull();
    expect(sam.claimable).toBe(false);
  });

  it("builds memberships with each person's workspaces", () => {
    expect(docs.memberships.find((m) => m.userId === "u-2")).toMatchObject({ role: "member", workspaceIds: ["ws-1"] });
  });

  it("keeps activity timestamps as the original text, because the hash covers them", () => {
    expect(docs.activity[0].at).toBe("2026-01-02T10:00:00.000Z");
  });

  it("keeps the activity hash chain intact", () => {
    expect(chainIntact(docs.activity)).toBe(true);
  });

  it("detects a broken activity chain", () => {
    const broken = docs.activity.map((a) => ({ ...a }));
    broken[1].prevHash = "tampered";
    expect(chainIntact(broken)).toBe(false);
  });

  it("copies automations and their org", () => {
    expect(docs.automations).toEqual([expect.objectContaining({ _id: "au-1", orgId: "org-1", url: "https://example.com/hook" })]);
  });
});

describe("activity hashes after migration", () => {
  it("passes when every row keeps its task and kind, and fails when one is missing", async () => {
    const { hashEntry } = await import("@/lib/cloud/tracker");
    const row = { _id: "a1", prevHash: "genesis", at: "2026-01-01T10:00:00.000Z", taskId: "t1", kind: "created", detail: "x" };
    const hash = hashEntry("genesis", "a1", row.at, "t1", "created", "x");
    expect(hashesIntact([{ ...row, hash }])).toBe(true);
    expect(hashesIntact([{ ...row, taskId: undefined, hash }])).toBe(false);
  });
});
