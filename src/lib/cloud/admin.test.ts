import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { banFromOrg, listUsers, requireSuperAdmin, setAccountStatus, signOutEverywhere, unbanFromOrg, userDetail } from "@/lib/cloud/admin";

type Doc = { _id: string; [field: string]: unknown };
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

const NOW = new Date("2026-04-01T10:00:00Z");
const ADMIN = { userId: "root", superAdmin: true };

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = new MongoClient(server.getUri());
  await client.connect();
  db = client.db("tidal_admin_test");
}, 180_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  for (const name of ["users", "sessions", "adminAudit", "memberships", "orgs", "orgBans", "invites"]) {
    await db.collection<Doc>(name).deleteMany({});
  }
  await db.collection<Doc>("orgs").insertOne({ _id: "o1", name: "Acme", kind: "organisation" });
  await db.collection<Doc>("users").insertMany([
    { _id: "root", name: "Root", email: "admin@tidal.com", platformRole: "superadmin", createdAt: NOW },
    { _id: "ada", name: "Ada Lovelace", email: "ada@example.com", createdAt: NOW },
    { _id: "mo", name: "Mo", email: "mo@example.com", createdAt: NOW, status: "suspended", statusReason: "left the company" },
    { _id: "vi", name: "Vi", email: null, createdAt: NOW, status: "active" },
  ]);
  await db.collection<Doc>("memberships").insertMany([
    { _id: "ada:o1", orgId: "o1", userId: "ada", role: "admin", workspaceIds: [] },
  ]);
  await db.collection<Doc>("sessions").insertMany([
    { _id: "s1", orgId: "o1", userId: "ada" },
    { _id: "s2", orgId: "o1", userId: "ada" },
    { _id: "s3", orgId: "o1", userId: "mo" },
  ]);
});

describe("who may use the admin console", () => {
  it("refuses people who are not the platform admin, and signed-out callers", () => {
    expect(() => requireSuperAdmin({ superAdmin: false })).toThrow("Only the platform admin can do that.");
    expect(() => requireSuperAdmin(null)).toThrow("Log in first.");
    expect(() => requireSuperAdmin({ superAdmin: true })).not.toThrow();
  });

  it("the console actions refuse a non-admin actor even if called directly", async () => {
    await expect(setAccountStatus(db, { userId: "ada", superAdmin: false }, "mo", "active", "")).rejects.toThrow("Only the platform admin");
    await expect(signOutEverywhere(db, { userId: "ada", superAdmin: false }, "mo")).rejects.toThrow("Only the platform admin");
  });
});

describe("finding accounts", () => {
  it("searches by name or email and filters by status", async () => {
    expect((await listUsers(db, { q: "lovelace" })).items.map((u) => u.id)).toEqual(["ada"]);
    expect((await listUsers(db, { q: "example.com" })).total).toBe(2);
    expect((await listUsers(db, { status: "suspended" })).items.map((u) => u.id)).toEqual(["mo"]);
    // Accounts from before the status field existed count as active.
    expect((await listUsers(db, { status: "active" })).total).toBe(3);
  });

  it("shows an account's organisations and the admin history on it", async () => {
    await setAccountStatus(db, ADMIN, "ada", "suspended", "testing the flow");
    const detail = await userDetail(db, "ada");
    expect(detail.user).toMatchObject({ id: "ada", status: "suspended", orgs: [{ id: "o1", name: "Acme", role: "admin" }] });
    expect(detail.audit[0]).toMatchObject({ action: "status:suspended", detail: "testing the flow", actorName: "admin@tidal.com" });
  });
});

describe("blocking, banning and restoring", () => {
  it("suspending ends the person's sessions at once and records a reason in the audit log", async () => {
    const row = await setAccountStatus(db, ADMIN, "ada", "suspended", "spam invites");
    expect(row).toMatchObject({ status: "suspended", statusReason: "spam invites" });
    expect(await db.collection("sessions").countDocuments({ userId: "ada" })).toBe(0);
    expect(await db.collection("adminAudit").findOne({ targetId: "ada" })).toMatchObject({ action: "status:suspended", actorId: "root" });
  });

  it("banning needs a reason; restoring does not", async () => {
    await expect(setAccountStatus(db, ADMIN, "ada", "banned", "   ")).rejects.toThrow("Give a reason.");
    expect((await setAccountStatus(db, ADMIN, "mo", "active", "")).status).toBe("active");
    expect((await db.collection<Doc>("users").findOne({ _id: "mo" }))?.statusReason).toBeNull();
  });

  it("nobody can block their own account or a platform admin", async () => {
    await expect(setAccountStatus(db, ADMIN, "root", "banned", "me")).rejects.toThrow("You can't change your own account here.");
    await db.collection<Doc>("users").updateOne({ _id: "ada" }, { $set: { platformRole: "superadmin" } });
    await expect(setAccountStatus(db, ADMIN, "ada", "suspended", "x")).rejects.toThrow("A platform admin can't be suspended or banned.");
  });

  it("signing out everywhere ends sessions but leaves the status alone", async () => {
    expect(await signOutEverywhere(db, ADMIN, "ada")).toEqual({ ended: 2 });
    expect((await db.collection<Doc>("users").findOne({ _id: "ada" }))?.status).toBeUndefined();
    await expect(signOutEverywhere(db, ADMIN, "root")).rejects.toThrow("Use Log out");
  });

  it("an unknown account is reported, not created", async () => {
    await expect(setAccountStatus(db, ADMIN, "ghost", "banned", "x")).rejects.toThrow("Account not found.");
  });
});

describe("organisation bans", () => {
  it("removes the person from that organisation, ends their sessions there, and blocks rejoining; the account stays", async () => {
    await db.collection<Doc>("memberships").insertOne({ _id: "mo:o1", orgId: "o1", userId: "mo", role: "member", workspaceIds: [] });
    await banFromOrg(db, ADMIN, "mo", "o1", "left the company");
    expect(await db.collection<Doc>("memberships").findOne({ _id: "mo:o1" })).toBeNull();
    expect(await db.collection("sessions").countDocuments({ userId: "mo" })).toBe(0);
    expect(await db.collection("orgBans").findOne({ orgId: "o1", userId: "mo" })).toMatchObject({ reason: "left the company" });
    // mo was already suspended in the seed; a ban from one organisation leaves that status as it was.
    expect((await db.collection<Doc>("users").findOne({ _id: "mo" }))?.status).toBe("suspended");
    const detail = await userDetail(db, "mo");
    expect(detail.orgBans).toEqual([expect.objectContaining({ orgId: "o1", orgName: "Acme", reason: "left the company" })]);
  });

  it("the organisation's only admin cannot be banned from it", async () => {
    await expect(banFromOrg(db, ADMIN, "ada", "o1", "no")).rejects.toMatchObject({ status: 409 });
    expect(await db.collection<Doc>("memberships").findOne({ _id: "ada:o1" })).not.toBeNull();
  });

  it("needs a reason, and the platform admin cannot be banned", async () => {
    await db.collection<Doc>("memberships").insertOne({ _id: "mo:o1", orgId: "o1", userId: "mo", role: "member", workspaceIds: [] });
    await expect(banFromOrg(db, ADMIN, "mo", "o1", "  ")).rejects.toMatchObject({ status: 400 });
    await expect(banFromOrg(db, ADMIN, "root", "o1", "reason")).rejects.toMatchObject({ status: 403 });
  });

  it("a ban can be lifted, and lifting it does not add the person back", async () => {
    await db.collection<Doc>("orgBans").insertOne({ _id: "b1", orgId: "o1", userId: "mo", reason: "x", createdAt: NOW, updatedAt: NOW });
    await unbanFromOrg(db, ADMIN, "mo", "o1");
    expect(await db.collection("orgBans").countDocuments({ userId: "mo" })).toBe(0);
    expect(await db.collection<Doc>("memberships").findOne({ userId: "mo", orgId: "o1" })).toBeNull();
  });
});
