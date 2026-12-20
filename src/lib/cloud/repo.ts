import type { Db } from "mongodb";
import { getDb } from "@/lib/cloud/mongo";
import type { AuthRepo, InviteDoc, MembershipDoc, OrgDoc, SessionDoc, UserDoc } from "@/lib/cloud/service";
import type { RoleDoc } from "@/lib/cloud/roles";

/** Atlas storage for the auth rules. Ids are strings; session and invite ids are token hashes. */
export function atlasRepo(db: Db): AuthRepo {
  const users = db.collection<UserDoc>("users");
  const orgs = db.collection<OrgDoc>("orgs");
  const memberships = db.collection<MembershipDoc>("memberships");
  const sessions = db.collection<SessionDoc>("sessions");
  const invites = db.collection<InviteDoc>("invites");
  const roles = db.collection<RoleDoc>("roles");

  return {
    userByEmail: (email) => users.findOne({ email }),
    userById: (id) => users.findOne({ _id: id }),
    insertUser: async (user) => { await users.insertOne(user); },
    replacePassword: async (userId, expectedHash, passwordHash) => {
      const result = await users.updateOne(
        { _id: userId, passwordHash: expectedHash },
        { $set: { passwordHash, claimable: false }, $inc: { credentialVersion: 1 } },
      );
      return result.modifiedCount === 1;
    },
    claimAccount: async (userId, claimTokenHash, name, passwordHash) => {
      const result = await users.updateOne(
        { _id: userId, claimable: true, passwordHash: null, claimTokenHash },
        { $set: { name, passwordHash, claimable: false }, $unset: { claimTokenHash: "" } },
      );
      return result.modifiedCount === 1;
    },
    membershipsOfUser: (userId) => memberships.find({ userId }).toArray(),
    advanceSession: async (tokenHash, credentialVersion) => {
      await sessions.updateOne({ _id: tokenHash }, { $set: { credentialVersion } });
    },
    setName: async (userId, name) => { await users.updateOne({ _id: userId }, { $set: { name } }); },
    deleteSessionsOfUser: async (userId, keepTokenHash) => { await sessions.deleteMany({ userId, _id: { $ne: keepTokenHash } }); },
    org: (id) => orgs.findOne({ _id: id }),
    insertOrg: async (org) => { await orgs.insertOne(org); },
    membership: (userId, orgId) => memberships.findOne({ userId, orgId }),
    membersOf: (orgId) => memberships.find({ orgId }).toArray(),
    orgBanned: async (orgId, userId) => (await db.collection("orgBans").countDocuments({ orgId, userId }, { limit: 1 })) > 0,
    insertMembership: async (m) => { await memberships.insertOne(m); },
    insertSession: async (s) => { await sessions.insertOne(s); },
    session: (tokenHash) => sessions.findOne({ _id: tokenHash }),
    deleteSession: async (tokenHash) => { await sessions.deleteOne({ _id: tokenHash }); },
    insertInvite: async (invite) => { await invites.insertOne(invite); },
    invite: (tokenHash) => invites.findOne({ _id: tokenHash }),
    claimInvite: async (tokenHash, at) => {
      const result = await invites.updateOne({ _id: tokenHash, usedAt: null }, { $set: { usedAt: at } });
      return result.modifiedCount === 1;
    },
    pendingInvites: (orgId, now) => invites.find({ orgId, usedAt: null, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).toArray(),
    customRole: async (orgId, roleId) => {
      const role = await roles.findOne({ _id: roleId, orgId });
      return role ? { name: role.name, permissions: role.permissions } : null;
    },
  };
}

export async function cloudRepo(): Promise<AuthRepo> {
  return atlasRepo(await getDb());
}
