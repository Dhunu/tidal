// Read-only check: walks the Atlas activity chain with the same code the app uses.
// Usage: pnpm tsx --env-file=.env scripts/check-atlas-activity.ts  (uses the only org, or --org-id=<orgId>)
import { closeMongo, getDb } from "@/lib/cloud/mongo";
import { tracker } from "@/lib/cloud/tracker";

async function main() {
  const db = await getDb();
  const given = process.argv.find((a) => a.startsWith("--org-id="))?.slice("--org-id=".length);
  const orgs = await db.collection<{ _id: string }>("orgs").find({}).toArray();
  const orgId = given ?? (orgs.length === 1 ? orgs[0]._id : undefined);
  if (!orgId) {
    console.error("Pass --org-id=<the org id>: there is more than one org.");
    process.exitCode = 1;
    await closeMongo();
    return;
  }
  const check = await tracker(db, { userId: "check", orgId, role: "admin", workspaceIds: [] }).verifyActivity();
  console.log(JSON.stringify(check));
  await closeMongo();
  if (!check.intact) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.name : "failed");
  process.exitCode = 1;
});
