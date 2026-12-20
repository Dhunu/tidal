// Issues the one-time setup code for a migrated account (the owner's account from the SQLite import).
// The code is shown once. Only its hash is stored, and the account is claimed when the code is used on sign-up.
// Usage: pnpm tsx --env-file=.env scripts/issue-claim-code.ts --email=you@example.com
import { newSessionToken, hashToken } from "@/lib/cloud/auth";
import { closeMongo, getDb } from "@/lib/cloud/mongo";

async function main() {
  const email = process.argv.find((a) => a.startsWith("--email="))?.slice("--email=".length)?.trim().toLowerCase();
  if (!email) throw new Error("Pass --email=<the account email>.");
  const db = await getDb();
  const user = await db.collection("users").findOne({ email, claimable: true, passwordHash: null });
  if (!user) {
    console.log("No unclaimed migrated account with that email. Nothing issued.");
    return;
  }
  const code = newSessionToken();
  await db.collection("users").updateOne({ _id: user._id }, { $set: { claimTokenHash: hashToken(code) } });
  console.log("Setup code (shown once, enter it on sign-up):");
  console.log(code);
}

main()
  .catch((error: unknown) => {
    console.error("could not issue a code:", error instanceof Error ? error.message : "unknown");
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
