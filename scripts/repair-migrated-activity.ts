// One-off repair. The first migration dropped taskId and kind from copied activity rows (a comment swallowed them).
// This sets only those two fields on activity rows that lack them, from SQLite (read only), then re-checks every hash.
// Tasks and everything else are not touched, so it is safe after the board has been used.
// Usage: pnpm tsx --env-file=.env scripts/repair-migrated-activity.ts
import path from "node:path";
import { hashesIntact, readSqlite } from "@/lib/cloud/migrate";
import { closeMongo, getDb } from "@/lib/cloud/mongo";

async function main() {
  const rows = readSqlite(path.join(process.cwd(), "data", "tracker.db"));
  const db = await getDb();
  const activity = db.collection<{ _id: string; taskId?: string; kind?: string }>("activity");
  let fixed = 0;
  for (const a of rows.activity) {
    const result = await activity.updateOne(
      { _id: String(a.id), $or: [{ taskId: { $exists: false } }, { kind: { $exists: false } }] },
      { $set: { taskId: String(a.task_id), kind: String(a.kind) } },
    );
    fixed += result.modifiedCount;
  }
  console.log(`repaired ${fixed} activity rows`);
  const all = await activity.find({}).sort({ seq: 1 }).toArray();
  const ok = hashesIntact(all);
  console.log(`${ok ? "ok  " : "DIFF"} hashes recomputed for ${all.length} activity rows`);
  if (!ok) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error("repair failed:", error instanceof Error ? error.name : "unknown");
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
