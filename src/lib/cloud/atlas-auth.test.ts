import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { atlasRepo } from "@/lib/cloud/repo";
import { closeMongo, getDb } from "@/lib/cloud/mongo";
import { acceptInvite, createInvite, login, resolveSession, signUp } from "@/lib/cloud/service";

// Runs against Atlas only when MONGODB_URI is set. Creates a throwaway org and removes it afterwards.
describe.skipIf(!process.env.MONGODB_URI)("auth on Atlas", () => {
  const tag = randomUUID().slice(0, 8);
  const adminEmail = `admin-${tag}@example.test`;
  const memberEmail = `member-${tag}@example.test`;
  let orgId: string | null = null;

  afterAll(async () => {
    const db = await getDb();
    const userIds = (await db.collection<{ _id: string; orgId?: string; email?: string }>("users").find({ email: { $in: [adminEmail, memberEmail] } }).toArray()).map((u) => u._id);
    if (orgId) {
      await db.collection<{ _id: string; orgId?: string; email?: string }>("orgs").deleteMany({ _id: orgId });
      await db.collection<{ _id: string; orgId?: string; email?: string }>("memberships").deleteMany({ orgId });
      await db.collection<{ _id: string; orgId?: string; email?: string }>("sessions").deleteMany({ orgId });
      await db.collection<{ _id: string; orgId?: string; email?: string }>("invites").deleteMany({ orgId });
    }
    await db.collection<{ _id: string; orgId?: string; email?: string }>("users").deleteMany({ _id: { $in: userIds } });
    await closeMongo();
  });

  it("signs up, logs in, invites, accepts and resolves sessions", async () => {
    const repo = atlasRepo(await getDb());
    const now = new Date();
    const { token } = await signUp(repo, { name: "Admin", orgName: `Test ${tag}`, email: adminEmail, password: "admin-password-1" }, now);
    const admin = await resolveSession(repo, token, now);
    expect(admin).toMatchObject({ role: "admin", name: "Admin" });
    orgId = admin!.orgId;

    await login(repo, { email: adminEmail, password: "admin-password-1" }, now);
    await expect(login(repo, { email: adminEmail, password: "wrong-password" }, now)).rejects.toMatchObject({ status: 401 });

    const invite = await createInvite(repo, admin!, { email: memberEmail, role: "member" }, now);
    const accepted = await acceptInvite(repo, invite.token, { name: "Member", password: "member-password-1" }, now);
    expect(await resolveSession(repo, accepted.token, now)).toMatchObject({ role: "member", orgId });
    await expect(acceptInvite(repo, invite.token, { name: "Member", password: "member-password-1" }, now))
      .rejects.toMatchObject({ status: 410 });
  }, 60_000);
});
