import { afterAll, describe, expect, it } from "vitest";
import { closeMongo, ensureIndexes, getDb } from "@/lib/cloud/mongo";

// Runs only when MONGODB_URI is in the environment (see the Atlas check in the change notes).
describe.skipIf(!process.env.MONGODB_URI)("Atlas connection", () => {
  afterAll(closeMongo);

  it("connects, creates the indexes, and is idempotent", async () => {
    const db = await getDb();
    expect((await db.command({ ping: 1 })).ok).toBe(1);
    await ensureIndexes(db);
    await ensureIndexes(db);
    const names = (await db.collection("tasks").indexes()).map((i) => i.name);
    expect(names).toEqual(expect.arrayContaining(["org_updated", "org_workspace"]));
  }, 30_000);
});
