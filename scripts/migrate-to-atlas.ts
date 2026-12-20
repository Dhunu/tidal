// Copies the SQLite tracker into Atlas. SQLite is only read. Safe to re-run: documents are upserted by id.
// Usage: pnpm tsx --env-file=.env scripts/migrate-to-atlas.ts --admin-email=you@example.com
import path from "node:path";
import { chainIntact, hashesIntact, readSqlite, toAtlas, writeAtlas } from "@/lib/cloud/migrate";
import { closeMongo, ensureIndexes, getDb } from "@/lib/cloud/mongo";

async function main() {
  const adminEmail = process.argv.find((a) => a.startsWith("--admin-email="))?.slice("--admin-email=".length);
  if (!adminEmail || !adminEmail.includes("@")) {
    console.error("Pass --admin-email=<the email you will sign up with>.");
    process.exitCode = 1;
    return;
  }
  const rows = readSqlite(path.join(process.cwd(), "data", "tracker.db"));
  const docs = toAtlas(rows, { adminEmail });

  const db = await getDb();
  await ensureIndexes(db);
  const written = await writeAtlas(db, docs);

  const orgIds = docs.orgs.map((o) => o._id);
  const checks: [string, number, string][] = [
    ["orgs", rows.orgs.length, "orgs"],
    ["workspaces", rows.workspaces.length, "workspaces"],
    ["projects", rows.projects.length, "projects"],
    ["tasks", rows.tasks.length, "tasks"],
    ["comments", rows.comments.length, "comments"],
    ["activity", rows.activity.length, "activity"],
  ];
  let ok = true;
  for (const [label, sqliteCount, collection] of checks) {
    const atlasCount = await db.collection(collection).countDocuments({ orgId: { $in: orgIds } });
    const match = atlasCount === sqliteCount;
    ok &&= match;
    console.log(`${match ? "ok  " : "DIFF"} ${label.padEnd(11)} sqlite=${sqliteCount} atlas=${atlasCount}`);
  }
  const activity = await db.collection("activity").find({ orgId: { $in: orgIds } }).sort({ seq: 1 }).toArray();
  const chain = chainIntact(activity);
  const hashes = hashesIntact(activity);
  ok &&= chain && hashes;
  console.log(`${chain ? "ok  " : "DIFF"} activity hash chain across ${activity.length} rows`);
  console.log(`${hashes ? "ok  " : "DIFF"} activity hashes recomputed from stored fields`);
  console.log("written per collection:", written);
  await closeMongo();
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
