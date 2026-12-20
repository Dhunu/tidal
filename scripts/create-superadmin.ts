/**
 * Creates the platform admin account with the app's own sign-up rules, then grants the platform role.
 * The password is read from a file, never from the command line, and is never printed.
 *   pnpm tsx --env-file=.env scripts/create-superadmin.ts --email=admin@tidal.com --password-file=<path>
 */
import { readFileSync } from "node:fs";
import { closeMongo, getDb } from "@/lib/cloud/mongo";
import { atlasRepo } from "@/lib/cloud/repo";
import { login, signUp } from "@/lib/cloud/service";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3).trim();
const email = arg("email")?.toLowerCase();
const passwordFile = arg("password-file");
if (!email || !passwordFile) {
  console.error("Usage: --email=<address> --password-file=<path>");
  process.exit(1);
}
const password = readFileSync(passwordFile as string, "utf8").replace(/\r?\n$/, "");

async function main(address: string) {
const db = await getDb();
const repo = atlasRepo(db);
const email = address;
try {
  if (await repo.userByEmail(email)) {
    console.log("An account with that email already exists. Nothing was created.");
  } else {
    // A one-person team, so no organisation name is needed.
    await signUp(repo, { name: "Platform admin", accountType: "personal", email, password }, new Date());
    console.log("Account created.");
  }
  await db.collection("users").updateOne({ email }, { $set: { platformRole: "superadmin" } });
  // Check that the password works, without printing it.
  await login(repo, { email, password }, new Date());
  console.log(`Ready: ${email} is the platform admin and its password signs in.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not create the account.");
  process.exitCode = 1;
} finally {
  await closeMongo();
}
}

main(email);
