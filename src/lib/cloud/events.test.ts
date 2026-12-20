import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const cfg = vi.hoisted(() => ({ SESSION_SECRET: undefined as string | undefined }));
vi.mock("@/lib/env", () => ({ env: () => cfg }));

import { EVENT_KEEP_DAYS, keyedHash, recentEvents, recordEvent } from "@/lib/cloud/events";

type Doc = { _id: string; [field: string]: unknown };
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = new MongoClient(server.getUri());
  await client.connect();
  db = client.db("tidal_events_test");
}, 180_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  cfg.SESSION_SECRET = "a-long-enough-test-secret-value-here";
  for (const name of ["userEvents", "orgs"]) await db.collection<Doc>(name).deleteMany({});
  await db.collection<Doc>("orgs").insertOne({ _id: "o1", name: "Acme" });
});

describe("keyedHash", () => {
  it("keeps nothing without a secret, so an address is never stored in a guessable form", () => {
    cfg.SESSION_SECRET = undefined;
    expect(keyedHash("203.0.113.9")).toBeNull();
  });

  it("hashes with the secret: same input gives the same value, and the address is not in it", () => {
    const a = keyedHash("203.0.113.9");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(keyedHash("203.0.113.9"));
    expect(a).not.toContain("203.0.113.9");
    expect(keyedHash("198.51.100.1")).not.toBe(a);
  });
});

describe("recordEvent", () => {
  it("stores the event without the raw address and expires it after 90 days", async () => {
    const at = new Date("2026-06-01T09:00:00Z");
    await recordEvent(db, { userId: "ada", orgId: "o1", kind: "login", ip: "203.0.113.9", userAgent: "Mozilla/5.0", at });
    const row = await db.collection<Doc>("userEvents").findOne({ userId: "ada" });
    expect(row).toMatchObject({ kind: "login", orgId: "o1", at });
    expect(JSON.stringify(row)).not.toContain("203.0.113.9");
    expect(JSON.stringify(row)).not.toContain("Mozilla");
    expect(new Date(row!.expiresAt as Date).getTime() - at.getTime()).toBe(EVENT_KEEP_DAYS * 24 * 60 * 60 * 1000);
  });

  it("lists the newest events first, with the organisation name", async () => {
    await recordEvent(db, { userId: "ada", orgId: "o1", kind: "login", at: new Date("2026-06-01T09:00:00Z") });
    await recordEvent(db, { userId: "ada", kind: "login_failed", at: new Date("2026-06-02T09:00:00Z") });
    const rows = await recentEvents(db, "ada");
    expect(rows.map((r) => r.kind)).toEqual(["login_failed", "login"]);
    expect(rows[1].orgName).toBe("Acme");
    expect(rows[0].orgName).toBeNull();
  });
});
