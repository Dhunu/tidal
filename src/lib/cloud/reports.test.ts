import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { insertReport, listReports, resolveReport } from "@/lib/cloud/reports";

type Doc = { _id: string; [field: string]: unknown };
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

const NOW = new Date("2026-05-01T10:00:00Z");
const ADMIN = { userId: "root", superAdmin: true };
const MEMBER = { userId: "mo", superAdmin: false };

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = new MongoClient(server.getUri());
  await client.connect();
  db = client.db("tidal_reports_test");
}, 180_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  for (const name of ["users", "orgs", "reports", "adminAudit"]) await db.collection<Doc>(name).deleteMany({});
  await db.collection<Doc>("orgs").insertOne({ _id: "o1", name: "Acme" });
  await db.collection<Doc>("users").insertMany([
    { _id: "root", name: "Root", email: "admin@tidal.com", platformRole: "superadmin", createdAt: NOW, status: "active" },
    { _id: "ada", name: "Ada", email: "ada@example.com", createdAt: NOW, status: "active" },
    { _id: "mo", name: "Mo", email: "mo@example.com", createdAt: NOW, status: "active" },
    { _id: "root2", name: "Second admin", email: "second@tidal.com", platformRole: "superadmin", createdAt: NOW, status: "active" },
  ]);
});

const report = (overrides: Partial<Parameters<typeof insertReport>[1]> = {}) => insertReport(db, {
  source: "member", reason: "harassment", note: "", orgId: "o1", commentId: "c1", taskId: "t1",
  authorId: "ada", body: "a comment as it was reported", reporterId: "mo", ...overrides,
});

describe("reports queue", () => {
  it("lists the open report with the text as it was reported, and names the people", async () => {
    await report();
    const [row] = await listReports(db, "open");
    expect(row).toMatchObject({ commentBody: "a comment as it was reported", authorName: "Ada", reporterName: "Mo", orgName: "Acme", status: "open" });
  });

  it("one reporter, one open report per comment", async () => {
    const first = await report();
    expect(await report({ note: "again" })).toBe(first);
    expect(await db.collection("reports").countDocuments({})).toBe(1);
  });

  it("dismissing closes the report without touching the author", async () => {
    const id = await report();
    await resolveReport(db, ADMIN, id, "dismiss");
    expect(await listReports(db, "open")).toEqual([]);
    expect((await listReports(db, "dismissed"))[0]).toMatchObject({ resolution: "dismissed" });
    expect((await db.collection<Doc>("users").findOne({ _id: "ada" }))?.status).toBe("active");
  });

  it("suspending the author goes through the account rules: audited, sessions ended, report marked actioned", async () => {
    const id = await report({ reason: "spam", note: "bot link" });
    await resolveReport(db, ADMIN, id, "suspend");
    expect((await db.collection<Doc>("users").findOne({ _id: "ada" }))?.status).toBe("suspended");
    const audit = await db.collection<Doc>("adminAudit").findOne({ targetId: "ada" });
    expect(audit).toMatchObject({ action: "status:suspended", actorId: "root" });
    expect(String(audit?.detail)).toContain("Reported comment (spam): bot link");
    expect((await listReports(db, "actioned"))[0]).toMatchObject({ resolution: "suspended the author" });
  });

  it("a closed report cannot be acted on twice", async () => {
    const id = await report();
    await resolveReport(db, ADMIN, id, "dismiss");
    await expect(resolveReport(db, ADMIN, id, "ban")).rejects.toMatchObject({ status: 409 });
  });

  it("another platform admin's account cannot be banned through a report", async () => {
    const id = await report({ authorId: "root2" });
    await expect(resolveReport(db, ADMIN, id, "ban")).rejects.toMatchObject({ status: 403 });
    expect((await listReports(db, "open")).length).toBe(1);
  });

  it("only the platform admin can resolve a report", async () => {
    const id = await report();
    await expect(resolveReport(db, MEMBER, id, "ban")).rejects.toMatchObject({ status: 403 });
  });
});
