// One-off: the users email index changed from `sparse` to a partial index (only string emails are unique).
// Atlas keeps the old index under the old name. The new one is built first, so there is never a moment without a unique email index.
// Usage: pnpm tsx --env-file=.env scripts/fix-user-email-index.ts
import { closeMongo, ensureIndexes, getDb } from "@/lib/cloud/mongo";

const OLD_NAME = "email_unique";

async function main() {
  const db = await getDb();
  const users = db.collection("users");
  // Build the new unique index first. If that fails (for example duplicate emails already exist), the old index stays in place.
  await ensureIndexes(db);
  const old = (await users.indexes()).find((i) => i.name === OLD_NAME);
  if (old) {
    await users.dropIndex(OLD_NAME);
    console.log(`dropped ${OLD_NAME}`);
  } else {
    console.log(`${OLD_NAME} not present`);
  }
  const after = (await users.indexes()).map((i) => i.name);
  console.log("users indexes:", after.join(", "));
}

main()
  .catch((error: unknown) => {
    console.error("fix failed:", error instanceof Error ? error.name : "unknown");
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
