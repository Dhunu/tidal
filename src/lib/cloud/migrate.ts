import { DatabaseSync } from "node:sqlite";
import type { Db } from "mongodb";
import { COLLECTIONS, type CollectionName } from "@/lib/cloud/schema";
import { hashEntry } from "@/lib/cloud/tracker";

export type SqliteRows = {
  orgs: Row[]; workspaces: Row[]; projects: Row[]; tags: Row[]; tasks: Row[]; task_tags: Row[];
  users: Row[]; workspace_members: Row[]; comments: Row[]; activity: Row[]; automations: Row[];
};
type Row = Record<string, string | number | null>;

export type AtlasDoc = { _id: string; orgId: string } & Record<string, unknown>;
export type AtlasDocs = Record<CollectionName, AtlasDoc[]>;

const TABLES: (keyof SqliteRows)[] = [
  "orgs", "workspaces", "projects", "tags", "tasks", "task_tags",
  "users", "workspace_members", "comments", "activity", "automations",
];

/** Opens the SQLite file read-only, so the migration can never change it. */
export function readSqlite(source: DatabaseSync | string): SqliteRows {
  const db = typeof source === "string" ? new DatabaseSync(source, { readOnly: true }) : source;
  const rows = {} as SqliteRows;
  for (const table of TABLES) rows[table] = db.prepare(`SELECT * FROM ${table}`).all() as Row[];
  if (typeof source === "string") db.close();
  return rows;
}

/** SQLite writes "2026-01-02 10:00:00" in UTC; the app writes ISO strings. Both become Dates. */
function when(value: string | number | null): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value);
  return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text) ? `${text.replace(" ", "T")}Z` : text);
}

function single<T>(list: T[], what: string): T {
  if (list.length !== 1) throw new Error(`Expected exactly one ${what} in SQLite, found ${list.length}.`);
  return list[0];
}

/** Maps SQLite rows to Atlas documents. Ids stay the same, so the migration can run again safely. */
export function toAtlas(rows: SqliteRows, { adminEmail }: { adminEmail: string }): AtlasDocs {
  const empty = Object.fromEntries(COLLECTIONS.map((name) => [name, []])) as unknown as AtlasDocs;
  const org = single(rows.orgs, "org");
  const orgId = String(org.id);
  const ORG = { orgId };
  const workspaceOf = new Map(rows.projects.map((p) => [String(p.id), p.workspace_id === null ? null : String(p.workspace_id)]));
  const tagsOf = new Map<string, string[]>();
  for (const link of rows.task_tags) {
    const list = tagsOf.get(String(link.task_id)) ?? [];
    list.push(String(link.tag_id));
    tagsOf.set(String(link.task_id), list);
  }
  const workspacesOf = new Map<string, string[]>();
  for (const link of rows.workspace_members) {
    const list = workspacesOf.get(String(link.user_id)) ?? [];
    list.push(String(link.workspace_id));
    workspacesOf.set(String(link.user_id), list);
  }
  const ownerAt = rows.users.find((u) => u.role === "admin");

  const users = rows.users.map((u) => {
    const isOwner = ownerAt !== undefined && u.id === ownerAt.id;
    return {
      _id: String(u.id), ...ORG, name: String(u.name), email: isOwner ? adminEmail.trim().toLowerCase() : null,
      passwordHash: null, claimable: isOwner, createdAt: when(u.created_at),
    };
  });

  return {
    ...empty,
    orgs: [{ _id: orgId, ...ORG, name: String(org.name), kind: "organisation", joinMode: "domain", domain: adminEmail.split("@")[1]?.toLowerCase() ?? null, createdAt: when(org.created_at), deletedAt: null }],
    workspaces: rows.workspaces.map((w) => ({
      _id: String(w.id), ...ORG, name: String(w.name), archivedAt: when(w.archived_at), createdAt: when(w.created_at), deletedAt: null,
    })),
    projects: rows.projects.map((p) => ({
      _id: String(p.id), ...ORG, workspaceId: p.workspace_id === null ? null : String(p.workspace_id),
      name: String(p.name), color: String(p.color), createdAt: when(p.created_at), deletedAt: null,
    })),
    tags: rows.tags.map((t) => ({
      _id: String(t.id), ...ORG, workspaceId: String(t.workspace_id), name: String(t.name), createdAt: when(t.created_at), deletedAt: null,
    })),
    tasks: rows.tasks.map((t) => ({
      _id: String(t.id), ...ORG,
      workspaceId: t.project_id === null ? null : (workspaceOf.get(String(t.project_id)) ?? null),
      projectId: t.project_id === null ? null : String(t.project_id),
      parentId: t.parent_id === null ? null : String(t.parent_id),
      title: String(t.title), notes: String(t.notes), status: String(t.status), priority: String(t.priority),
      dueDate: t.due_date === null ? null : String(t.due_date).slice(0, 10),
      period: String(t.period ?? ""), tagIds: tagsOf.get(String(t.id)) ?? [],
      createdAt: when(t.created_at), updatedAt: when(t.updated_at), completedAt: when(t.completed_at), deletedAt: null,
    })),
    users,
    memberships: rows.users.map((u) => ({
      _id: `${u.id}:${orgId}`, ...ORG, userId: String(u.id), role: String(u.role), workspaceIds: workspacesOf.get(String(u.id)) ?? [],
    })),
    comments: rows.comments.map((c) => ({
      _id: String(c.id), ...ORG, taskId: String(c.task_id), body: String(c.body), createdAt: when(c.created_at), deletedAt: null,
    })),
    activity: rows.activity
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map((a) => ({
        // at stays text: the hash covers it exactly as written.
        _id: String(a.id), ...ORG, seq: Number(a.seq), at: String(a.at),
        taskId: String(a.task_id), kind: String(a.kind),
        detail: String(a.detail), prevHash: String(a.prev_hash), hash: String(a.hash),
      })),
    automations: rows.automations.map((a) => ({
      _id: String(a.id), ...ORG, status: String(a.status), url: String(a.url), createdAt: when(a.created_at), deletedAt: null,
    })),
  };
}

/** Each activity row must store the hash of the row before it, the way the app writes it. */
/** Recomputes every entry's hash from its stored fields. Catches rows that were copied with a missing field. */
export function hashesIntact(activity: Record<string, unknown>[]): boolean {
  return activity.every((a) =>
    hashEntry(String(a.prevHash), String(a._id), String(a.at), String(a.taskId), String(a.kind), String(a.detail), a.actorId == null ? null : String(a.actorId)) === a.hash,
  );
}

export function chainIntact(activity: Record<string, unknown>[]): boolean {
  for (let i = 1; i < activity.length; i++) {
    if (activity[i].prevHash !== activity[i - 1].hash) return false;
  }
  return true;
}

/**
 * Upserts every document by _id. Re-running updates the same documents, never duplicates.
 * Users are inserted only once, so a password set after claiming the account is never wiped.
 */
export async function writeAtlas(db: Db, docs: AtlasDocs): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [name, list] of Object.entries(docs) as [CollectionName, AtlasDoc[]][]) {
    counts[name] = list.length;
    if (list.length === 0) continue;
    const ops = list.map(({ _id, ...fields }) => ({
      updateOne: {
        filter: { _id },
        update: name === "users" ? { $setOnInsert: fields } : { $set: fields },
        upsert: true,
      },
    }));
    await db.collection<AtlasDoc>(name).bulkWrite(ops, { ordered: false });
  }
  return counts;
}
