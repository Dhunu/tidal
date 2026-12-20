/**
 * Makes an existing account the platform admin. Run it yourself, once:
 *   pnpm tsx --env-file=.env scripts/grant-superadmin.ts --email=admin@tidal.com
 * The account must already exist: sign it up at /signup first. Nothing in the app can grant this role.
 */
import { closeMongo, getDb } from "@/lib/cloud/mongo";

const email = process.argv.find((a) => a.startsWith("--email="))?.slice("--email=".length).trim().toLowerCase();
if (!email) {
  console.error("Usage: --email=<address>");
  process.exit(1);
}

const db = await getDb();
const res = await db.collection("users").updateOne({ email }, { $set: { platformRole: "superadmin" } });
await closeMongo();
if (res.matchedCount === 0) {
  console.error("No account with that email. Sign it up at /signup first, then run this again.");
  process.exit(1);
}
console.log(res.modifiedCount === 1 ? `Granted: ${email} is now the platform admin.` : `${email} was already the platform admin.`);
