import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { AuthError, type AccountStatus, type UserDoc } from "@/lib/cloud/service";
import { recentEvents } from "@/lib/cloud/events";

/** Platform-wide reads and the account actions of the super admin. Counts and account details only: never ticket text. */

export const PAGE_SIZE = 25;
export const ACCOUNT_STATUSES: readonly AccountStatus[] = ["active", "suspended", "banned"];

export function requireSuperAdmin(actor: { superAdmin: boolean } | null): void {
  if (!actor) throw new AuthError("Log in first.", 401);
  if (!actor.superAdmin) throw new AuthError("Only the platform admin can do that.", 403);
}

export type AdminOrgLink = { id: string; name: string; role: string };
export type AdminUserRow = {
  id: string; name: string; email: string | null; status: AccountStatus; statusReason: string | null;
  superAdmin: boolean; createdAt: string | null; orgs: AdminOrgLink[];
};
export type AdminAuditRow = { id: string; at: string; action: string; actorName: string; targetId: string; targetName: string; detail: string };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const statusMatch = (status: AccountStatus) =>
  status === "active"
    ? { $or: [{ status: "active" }, { status: { $exists: false } }, { status: null }] }
    : { status };

async function orgsForUsers(db: Db, userIds: string[]): Promise<Map<string, AdminOrgLink[]>> {
  const map = new Map<string, AdminOrgLink[]>();
  if (userIds.length === 0) return map;
  const memberships = await db.collection<{ _id: string; orgId: string; userId: string; role: string }>("memberships")
    .find({ userId: { $in: userIds } }).toArray();
  const orgIds = [...new Set(memberships.map((m) => m.orgId))];
  const orgs = await db.collection<{ _id: string; name: string }>("orgs").find({ _id: { $in: orgIds } }).toArray();
  const names = new Map(orgs.map((o) => [o._id, o.name]));
  for (const m of memberships) {
    const list = map.get(m.userId) ?? [];
    list.push({ id: m.orgId, name: names.get(m.orgId) ?? "Unknown", role: m.role });
    map.set(m.userId, list);
  }
  return map;
}

const toRow = (u: UserDoc, orgs: AdminOrgLink[]): AdminUserRow => ({
  id: u._id, name: u.name, email: u.email, status: u.status ?? "active", statusReason: u.statusReason ?? null,
  superAdmin: u.platformRole === "superadmin", createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null, orgs,
});

export async function listUsers(db: Db, opts: { q?: string; status?: string; page?: number }) {
  const users = db.collection<UserDoc>("users");
  const clauses: Record<string, unknown>[] = [];
  const q = opts.q?.trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    clauses.push({ $or: [{ email: rx }, { name: rx }] });
  }
  if (opts.status && (ACCOUNT_STATUSES as readonly string[]).includes(opts.status)) {
    clauses.push(statusMatch(opts.status as AccountStatus));
  }
  const where = clauses.length ? { $and: clauses } : {};
  const page = Math.max(0, Math.floor(opts.page ?? 0));
  const total = await users.countDocuments(where);
  const rows = await users.find(where).sort({ createdAt: -1 }).skip(page * PAGE_SIZE).limit(PAGE_SIZE).toArray();
  const orgs = await orgsForUsers(db, rows.map((r) => r._id));
  return { total, page, pageSize: PAGE_SIZE, items: rows.map((r) => toRow(r, orgs.get(r._id) ?? [])) };
}

async function auditRows(db: Db, filter: Record<string, unknown>, limit: number): Promise<AdminAuditRow[]> {
  const rows = await db.collection<{ _id: string; at: Date; actorId: string; action: string; targetId: string; detail: string }>("adminAudit")
    .find(filter).sort({ at: -1 }).limit(limit).toArray();
  const ids = [...new Set(rows.flatMap((r) => [r.actorId, r.targetId]))];
  const people = await db.collection<UserDoc>("users").find({ _id: { $in: ids } }).toArray();
  const names = new Map(people.map((u) => [u._id, u.email ?? u.name]));
  return rows.map((r) => ({
    id: r._id, at: new Date(r.at).toISOString(), action: r.action, detail: r.detail,
    actorName: names.get(r.actorId) ?? "Unknown", targetId: r.targetId, targetName: names.get(r.targetId) ?? "Deleted account",
  }));
}

export async function userDetail(db: Db, userId: string) {
  const user = await db.collection<UserDoc>("users").findOne({ _id: userId });
  if (!user) throw new AuthError("Account not found.", 404);
  const orgs = (await orgsForUsers(db, [userId])).get(userId) ?? [];
  const sessions = await db.collection("sessions").countDocuments({ userId });
  const audit = await auditRows(db, { targetId: userId }, 20);
  const events = await recentEvents(db, userId);
  const bans = await db.collection<{ orgId: string; reason: string; updatedAt: Date }>("orgBans").find({ userId }).toArray();
  const banNames = new Map((await db.collection<{ _id: string; name: string }>("orgs").find({ _id: { $in: bans.map((b) => b.orgId) } }).toArray()).map((o) => [o._id, o.name]));
  const orgBans = bans.map((b) => ({ orgId: b.orgId, orgName: banNames.get(b.orgId) ?? "Unknown", reason: b.reason, at: new Date(b.updatedAt).toISOString() }));
  return {
    user: toRow(user, orgs), statusChangedAt: user.statusChangedAt ? new Date(user.statusChangedAt).toISOString() : null,
    sessions, audit, events, orgBans,
  };
}

async function audit(db: Db, actorId: string, action: string, targetId: string, detail: string) {
  await db.collection<{ _id: string; at: Date; actorId: string; action: string; targetId: string; detail: string }>("adminAudit")
    .insertOne({ _id: randomUUID(), at: new Date(), actorId, action, targetId, detail });
}

/** Suspend (block) or ban an account. Suspending or banning ends its sessions at once. Restoring keeps the old reason in the log. */
export async function setAccountStatus(
  db: Db, actor: { userId: string; superAdmin: boolean }, userId: string, status: AccountStatus, reason: string,
) {
  requireSuperAdmin(actor);
  if (userId === actor.userId) throw new AuthError("You can't change your own account here.", 400);
  const users = db.collection<UserDoc>("users");
  const user = await users.findOne({ _id: userId });
  if (!user) throw new AuthError("Account not found.", 404);
  if (user.platformRole === "superadmin") throw new AuthError("A platform admin can't be suspended or banned.", 403);
  const note = reason.trim();
  if (status !== "active" && !note) throw new AuthError("Give a reason. It is shown in the audit log.", 400);
  const now = new Date();
  await users.updateOne({ _id: userId }, { $set: { status, statusReason: status === "active" ? null : note, statusChangedAt: now } });
  if (status !== "active") await db.collection("sessions").deleteMany({ userId });
  await audit(db, actor.userId, `status:${status}`, userId, status === "active" ? `restored (was ${user.status ?? "active"})` : note);
  return toRow({ ...user, status, statusReason: status === "active" ? null : note }, (await orgsForUsers(db, [userId])).get(userId) ?? []);
}

/** Ends every session of an account without changing its status. */
export async function signOutEverywhere(db: Db, actor: { userId: string; superAdmin: boolean }, userId: string) {
  requireSuperAdmin(actor);
  if (userId === actor.userId) throw new AuthError("Use Log out to end your own session.", 400);
  const user = await db.collection<UserDoc>("users").findOne({ _id: userId });
  if (!user) throw new AuthError("Account not found.", 404);
  const res = await db.collection("sessions").deleteMany({ userId });
  await audit(db, actor.userId, "sessions:ended", userId, `${res.deletedCount} session(s) ended`);
  return { ended: res.deletedCount };
}

export async function auditLog(db: Db, limit = 100) {
  return auditRows(db, {}, limit);
}

export async function listOrgs(db: Db) {
  const orgs = await db.collection<{ _id: string; name: string; kind?: string }>("orgs").find({}).sort({ name: 1 }).limit(200).toArray();
  return Promise.all(orgs.map(async (o) => ({
    id: o._id,
    name: o.name,
    kind: o.kind ?? "organisation",
    members: await db.collection("memberships").countDocuments({ orgId: o._id }),
    workspaces: await db.collection("workspaces").countDocuments({ orgId: o._id, deletedAt: null, archivedAt: null }),
    tasks: await db.collection("tasks").countDocuments({ orgId: o._id, deletedAt: null }),
  })));
}

export async function overview(db: Db) {
  const count = (name: string, filter: Record<string, unknown> = {}) => db.collection(name).countDocuments(filter);
  const [users, suspended, banned, orgs, memberships, workspaces, tasks, comments, sessions] = await Promise.all([
    count("users"),
    count("users", { status: "suspended" }),
    count("users", { status: "banned" }),
    count("orgs"),
    count("memberships"),
    count("workspaces", { deletedAt: null, archivedAt: null }),
    count("tasks", { deletedAt: null }),
    count("comments", { deletedAt: null }),
    count("sessions"),
  ]);
  return {
    totals: { users, active: users - suspended - banned, suspended, banned, orgs, memberships, workspaces, tasks, comments, sessions },
    recent: await auditLog(db, 8),
  };
}

/**
 * Removes someone from one organisation and blocks them from rejoining it. Their account and their other
 * organisations stay. The organisation's only admin cannot be banned: hand the admin role over first.
 */
export async function banFromOrg(db: Db, actor: { userId: string; superAdmin: boolean }, userId: string, orgId: string, reason: string) {
  requireSuperAdmin(actor);
  const note = reason.trim();
  if (!note) throw new AuthError("Give a reason. It is shown in the audit log.", 400);
  const user = await db.collection<UserDoc>("users").findOne({ _id: userId });
  if (!user) throw new AuthError("Account not found.", 404);
  if (user.platformRole === "superadmin") throw new AuthError("A platform admin can't be banned.", 403);
  const org = await db.collection<{ _id: string; name: string }>("orgs").findOne({ _id: orgId });
  if (!org) throw new AuthError("Organisation not found.", 404);
  const membership = await db.collection<{ _id: string; role: string }>("memberships").findOne({ orgId, userId });
  if (membership?.role === "admin") throw new AuthError("This person is the admin of that organisation. Hand admin over first.", 409);
  const now = new Date();
  await db.collection("memberships").deleteOne({ orgId, userId });
  await db.collection("sessions").deleteMany({ orgId, userId });
  if (user.email) await db.collection("invites").deleteMany({ orgId, email: user.email, usedAt: null });
  await db.collection("orgBans").updateOne(
    { orgId, userId },
    { $set: { reason: note, updatedAt: now }, $setOnInsert: { _id: randomUUID(), orgId, userId, createdAt: now } },
    { upsert: true },
  );
  await audit(db, actor.userId, `org-ban:${org.name}`, userId, note);
}

/** Lifts an organisation ban. The person is not added back: an admin invites them again. */
export async function unbanFromOrg(db: Db, actor: { userId: string; superAdmin: boolean }, userId: string, orgId: string) {
  requireSuperAdmin(actor);
  const result = await db.collection("orgBans").deleteOne({ orgId, userId });
  if (result.deletedCount === 0) throw new AuthError("No ban found for that organisation.", 404);
  const org = await db.collection<{ _id: string; name: string }>("orgs").findOne({ _id: orgId });
  await audit(db, actor.userId, `org-unban:${org?.name ?? orgId}`, userId, "ban lifted");
}
