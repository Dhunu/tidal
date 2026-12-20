import { describe, expect, it } from "vitest";
import {
  type AuthRepo, type CurrentUser, type InviteDoc, type MembershipDoc, type OrgDoc, type SessionDoc, type UserDoc,
  acceptInvite, createInvite, inviteDetails, login, logout, resolveSession, signUp,
} from "@/lib/cloud/service";
import { hashPassword, hashToken } from "@/lib/cloud/auth";
import type { PermissionKey } from "@/lib/permissions";
import { changePassword, organisationsOf, switchOrganisation, updateName } from "@/lib/cloud/service";

/** In-memory stand-in for Atlas, so the rules are tested without a network. */
type RoleRow = { _id: string; orgId: string; name: string; permissions: string[] };
function memoryRepo(seed: { users?: UserDoc[]; orgs?: OrgDoc[]; memberships?: MembershipDoc[] } = {}) {
  const users = new Map((seed.users ?? []).map((u) => [u._id, { ...u }]));
  const orgs = new Map((seed.orgs ?? []).map((o) => [o._id, o]));
  const memberships = new Map((seed.memberships ?? []).map((m) => [m._id, m]));
  const sessions = new Map<string, SessionDoc>();
  const bans = new Set<string>();
  const invites = new Map<string, InviteDoc>();
  const roles = new Map<string, RoleRow>();
  const repo: AuthRepo = {
    async customRole(orgId, roleId) {
      const r = roles.get(roleId);
      return r && r.orgId === orgId ? { name: r.name, permissions: r.permissions } : null;
    },
    async userByEmail(email) { return [...users.values()].find((u) => u.email === email) ?? null; },
    async userById(id) { return users.get(id) ?? null; },
    async insertUser(u) { if ([...users.values()].some((x) => x.email && x.email === u.email)) throw new Error("dup email"); users.set(u._id, u); },
    async replacePassword(id, expectedHash, passwordHash) {
      const u = users.get(id)!;
      if (u.passwordHash !== expectedHash) return false;
      users.set(id, { ...u, passwordHash, claimable: false, credentialVersion: (u.credentialVersion ?? 0) + 1 });
      return true;
    },
    async claimAccount(id, claimTokenHash, name, passwordHash) {
      const u = users.get(id);
      if (!u || !u.claimable || u.passwordHash !== null || u.claimTokenHash !== claimTokenHash) return false;
      users.set(id, { ...u, name, passwordHash, claimable: false, claimTokenHash: null });
      return true;
    },
    async membershipsOfUser(userId) { return [...memberships.values()].filter((m) => m.userId === userId); },
    async advanceSession(h, version) { const s = sessions.get(h); if (s) sessions.set(h, { ...s, credentialVersion: version }); },
    async setName(id, name) { users.set(id, { ...users.get(id)!, name }); },
    async deleteSessionsOfUser(userId, keep) { for (const [k, s] of sessions) if (s.userId === userId && k !== keep) sessions.delete(k); },
    async org(id) { return orgs.get(id) ?? null; },
    async insertOrg(o) { orgs.set(o._id, o); },
    async membership(userId, orgId) { return [...memberships.values()].find((m) => m.userId === userId && m.orgId === orgId) ?? null; },
    async membersOf(orgId) { return [...memberships.values()].filter((m) => m.orgId === orgId); },
    async orgBanned(orgId, userId) { return bans.has(`${orgId}:${userId}`); },
    async insertMembership(m) { memberships.set(m._id, m); },
    async insertSession(s) { sessions.set(s._id, s); },
    async session(h) { return sessions.get(h) ?? null; },
    async deleteSession(h) { sessions.delete(h); },
    async insertInvite(i) { invites.set(i._id, i); },
    async invite(h) { return invites.get(h) ?? null; },
    async claimInvite(h, at) {
      const i = invites.get(h);
      if (!i || i.usedAt) return false;
      invites.set(h, { ...i, usedAt: at });
      return true;
    },
    async pendingInvites(orgId, now) {
      return [...invites.values()].filter((i) => i.orgId === orgId && !i.usedAt && i.expiresAt > now);
    },
  };
  return { repo, users, invites, sessions, memberships, roles, bans };
}

const NOW = new Date("2026-01-10T12:00:00Z");

async function signedInAdmin(repo: AuthRepo): Promise<CurrentUser> {
  const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
  const user = await resolveSession(repo, token, NOW);
  if (!user) throw new Error("no session");
  return user;
}

describe("sign-up", () => {
  it("creates an org with the caller as admin and starts a session", async () => {
    const { repo, users, memberships } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: " Ada@example.com ", password: "long-password-1" }, NOW);
    const who = await resolveSession(repo, token, NOW);
    expect(who).toMatchObject({ name: "Ada", email: "ada@example.com", orgName: "Acme", role: "admin" });
    const stored = [...users.values()][0];
    expect(stored.passwordHash?.startsWith("$argon2id$")).toBe(true);
    expect([...memberships.values()][0].role).toBe("admin");
  });

  it("refuses a second account for the same email", async () => {
    const { repo } = memoryRepo();
    await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    await expect(signUp(repo, { name: "Ada", orgName: "X", email: "ada@example.com", password: "long-password-2" }, NOW))
      .rejects.toMatchObject({ status: 409 });
  });

  it("rejects a short password and a bad email without saying which field before the first", async () => {
    const { repo } = memoryRepo();
    await expect(signUp(repo, { name: "A", orgName: "O", email: "nope", password: "long-password-1" }, NOW))
      .rejects.toMatchObject({ status: 400, message: "Enter a valid email." });
    await expect(signUp(repo, { name: "A", orgName: "O", email: "a@b.co", password: "short" }, NOW))
      .rejects.toMatchObject({ status: 400, message: "Use at least 8 characters." });
  });

  it("lets the migrated owner claim the account with their chosen password", async () => {
    const owner: UserDoc = {
      _id: "u-1", orgId: "org-1", email: "owner@example.com", name: "You",
      passwordHash: null, claimable: true, createdAt: NOW, claimTokenHash: hashToken("setup-code-abc"),
    };
    const { repo, users } = memoryRepo({
      users: [owner],
      orgs: [{ _id: "org-1", name: "Acme", kind: "organisation", joinMode: "domain", domain: "example.com", createdAt: NOW }],
      memberships: [{ _id: "u-1:org-1", orgId: "org-1", userId: "u-1", role: "admin", workspaceIds: [] }],
    });
    const { token } = await signUp(repo, { name: "Pat", orgName: "ignored", email: "owner@example.com", password: "long-password-1", claimCode: "setup-code-abc" }, NOW);
    expect(await resolveSession(repo, token, NOW)).toMatchObject({ userId: "u-1", name: "Pat", orgName: "Acme" });
    expect(users.get("u-1")!.passwordHash).not.toBeNull();
  });
});

describe("login and logout", () => {
  it("logs in with the right password and refuses the wrong one with the same message as an unknown email", async () => {
    const { repo } = memoryRepo();
    await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    await expect(login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW)).resolves.toHaveProperty("token");
    const wrong = await login(repo, { email: "ada@example.com", password: "nope" }, NOW).catch((e) => e);
    const unknown = await login(repo, { email: "who@example.com", password: "nope" }, NOW).catch((e) => e);
    expect(wrong).toMatchObject({ status: 401, message: "Wrong email or password." });
    expect(unknown).toMatchObject({ status: 401, message: "Wrong email or password." });
  });

  it("ends a session on logout", async () => {
    const { repo } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    await logout(repo, token);
    expect(await resolveSession(repo, token, NOW)).toBeNull();
  });

  it("expires a session after 30 days and removes it", async () => {
    const { repo, sessions } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    const later = new Date(NOW.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect(await resolveSession(repo, token, later)).toBeNull();
    expect(sessions.has(hashToken(token))).toBe(false);
  });

  it("stores only the hash of the session token", async () => {
    const { repo, sessions } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(sessions.has(token)).toBe(false);
    expect(sessions.has(hashToken(token))).toBe(true);
  });
});

describe("invites", () => {
  it("only an admin can invite", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    const member = { ...admin, role: "member", roleName: "Member", permissions: ["read", "comment", "edit"] as PermissionKey[] };
    await expect(createInvite(repo, member, { email: "sam@example.com", role: "member" }, NOW)).rejects.toMatchObject({ status: 403 });
  });

  it("creates a 7-day invite and shows its details before the person signs up", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    const { token, expiresAt } = await createInvite(repo, admin, { email: "Sam@example.com", role: "viewer" }, NOW);
    expect(expiresAt.toISOString()).toBe("2026-01-17T12:00:00.000Z");
    expect(await inviteDetails(repo, token, NOW)).toMatchObject({ status: "ok", email: "sam@example.com", role: "viewer", orgName: "Acme", accountExists: false });
  });

  it("refuses to invite someone already in the org", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    await expect(createInvite(repo, admin, { email: "ada@example.com", role: "member" }, NOW)).rejects.toMatchObject({ status: 409 });
  });

  it("an organisation with an admin cannot invite a second admin, and an admin invite cannot be accepted either", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    await expect(createInvite(repo, admin, { email: "sam@example.com", role: "admin" }, NOW)).rejects.toMatchObject({ status: 409 });
    // A second pending admin invite (made while the first was still open) is refused when it is accepted.
    const token = "pending-admin-invite-token";
    await repo.insertInvite({
      _id: hashToken(token), orgId: admin.orgId, email: "sam@example.com", role: "admin", invitedBy: admin.userId,
      createdAt: NOW, expiresAt: new Date("2027-01-01T00:00:00Z"), usedAt: null,
    });
    await expect(acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, NOW)).rejects.toMatchObject({ status: 409 });
    expect(await repo.invite(hashToken(token))).toMatchObject({ usedAt: null });
  });

  it("a custom role with the manage-team permission can invite, and invites show its name", async () => {
    const { repo, roles } = memoryRepo();
    const admin = await signedInAdmin(repo);
    roles.set("role-hr", { _id: "role-hr", orgId: admin.orgId, name: "HR", permissions: ["read", "manage_team"] });
    const hr = { ...admin, role: "role-hr", roleName: "HR", permissions: ["read", "manage_team"] as PermissionKey[] };
    const { token } = await createInvite(repo, hr, { email: "sam@example.com", role: "role-hr" }, NOW);
    expect(await inviteDetails(repo, token, NOW)).toMatchObject({ status: "ok", roleName: "HR" });
  });

  it("a custom role without manage-team cannot invite", async () => {
    const { repo, roles } = memoryRepo();
    const admin = await signedInAdmin(repo);
    roles.set("role-ops", { _id: "role-ops", orgId: admin.orgId, name: "Ops", permissions: ["read"] });
    const ops = { ...admin, role: "role-ops", roleName: "Ops", permissions: ["read"] as PermissionKey[] };
    await expect(createInvite(repo, ops, { email: "sam@example.com", role: "viewer" }, NOW)).rejects.toMatchObject({ status: 403 });
  });

  it("refuses an invite to a role that does not exist", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    await expect(createInvite(repo, admin, { email: "sam@example.com", role: "role-gone" }, NOW)).rejects.toMatchObject({ status: 400 });
  });

  it("a person who joins with a custom role gets that role's name and permissions", async () => {
    const { repo, roles } = memoryRepo();
    const admin = await signedInAdmin(repo);
    roles.set("role-ops", { _id: "role-ops", orgId: admin.orgId, name: "Ops", permissions: ["read", "comment"] });
    const { token } = await createInvite(repo, admin, { email: "sam@example.com", role: "role-ops" }, NOW);
    const { token: session } = await acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, NOW);
    expect(await resolveSession(repo, session, NOW)).toMatchObject({ role: "role-ops", roleName: "Ops", permissions: ["read", "comment"] });
  });

  it("refuses to accept an invite whose custom role was deleted since it was sent", async () => {
    const { repo, roles } = memoryRepo();
    const admin = await signedInAdmin(repo);
    roles.set("role-ops", { _id: "role-ops", orgId: admin.orgId, name: "Ops", permissions: ["read"] });
    const { token } = await createInvite(repo, admin, { email: "sam@example.com", role: "role-ops" }, NOW);
    roles.delete("role-ops");
    await expect(acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, NOW)).rejects.toMatchObject({ status: 410 });
  });

  it("accepts once: a second use is refused", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    const { token } = await createInvite(repo, admin, { email: "sam@example.com", role: "member" }, NOW);
    const { token: session } = await acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, NOW);
    expect(await resolveSession(repo, session, NOW)).toMatchObject({ name: "Sam", role: "member", orgName: "Acme" });
    await expect(acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, NOW)).rejects.toMatchObject({ status: 410 });
  });

  it("refuses an expired invite", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    const { token, expiresAt } = await createInvite(repo, admin, { email: "sam@example.com", role: "member" }, NOW);
    await expect(acceptInvite(repo, token, { name: "Sam", password: "sam-password-1" }, expiresAt))
      .rejects.toMatchObject({ status: 410, message: "This invite has expired. Ask for a new one." });
  });

  it("refuses an unknown token", async () => {
    const { repo } = memoryRepo();
    await expect(acceptInvite(repo, "made-up", { name: "Sam", password: "sam-password-1" }, NOW)).rejects.toMatchObject({ status: 404 });
  });

  it("an existing account accepts with its own password, and a typo does not use the invite up", async () => {
    const { repo } = memoryRepo();
    const admin = await signedInAdmin(repo);
    await signUp(repo, { name: "Sam", orgName: "Elsewhere", email: "sam@example.com", password: "sam-password-1" }, NOW);
    const { token } = await createInvite(repo, admin, { email: "sam@example.com", role: "member" }, NOW);
    await expect(acceptInvite(repo, token, { password: "typo-password" }, NOW)).rejects.toMatchObject({ status: 401 });
    const { token: session } = await acceptInvite(repo, token, { password: "sam-password-1" }, NOW);
    expect(await resolveSession(repo, session, NOW)).toMatchObject({ name: "Sam", orgName: "Acme", role: "member" });
  });

  it("a person banned from an organisation cannot rejoin it with an invite, even with the right password", async () => {
    const { repo, bans } = memoryRepo();
    const admin = await signedInAdmin(repo);
    await signUp(repo, { name: "Sam", orgName: "Elsewhere", email: "sam@example.com", password: "sam-password-1" }, NOW);
    const sam = await repo.userByEmail("sam@example.com");
    bans.add(`${admin.orgId}:${sam!._id}`);
    const { token } = await createInvite(repo, admin, { email: "sam@example.com", role: "member" }, NOW);
    await expect(acceptInvite(repo, token, { password: "sam-password-1" }, NOW)).rejects.toMatchObject({ status: 403 });
    expect(await repo.membership(sam!._id, admin.orgId)).toBeNull();
  });
});

describe("account type at sign-up", () => {
  it("an organisation takes the name it is given", async () => {
    const { repo } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", accountType: "organisation", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).toMatchObject({ orgName: "Acme", orgKind: "organisation" });
  });

  it("an organisation must be named", async () => {
    const { repo } = memoryRepo();
    await expect(signUp(repo, { name: "Ada", accountType: "organisation", email: "ada@example.com", password: "long-password-1" }, NOW))
      .rejects.toMatchObject({ status: 400, message: "Name your organisation." });
  });

  it("a one-person team needs no name and is marked personal", async () => {
    const { repo } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", accountType: "personal", email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).toMatchObject({ orgName: "Ada's team", orgKind: "personal", role: "admin" });
  });
});

describe("profile", () => {
  it("changing the password signs out other sessions and keeps this one", async () => {
    const { repo } = memoryRepo();
    const email = "ada@example.com";
    const { token: first } = await signUp(repo, { name: "Ada", orgName: "Acme", email, password: "long-password-1" }, NOW);
    const { token: second } = await login(repo, { email, password: "long-password-1" }, NOW);
    const me = (await resolveSession(repo, first, NOW))!;
    await changePassword(repo, me, first, { currentPassword: "long-password-1", newPassword: "new-long-password-2" });
    expect(await resolveSession(repo, first, NOW)).not.toBeNull();
    expect(await resolveSession(repo, second, NOW)).toBeNull();
    await expect(login(repo, { email, password: "long-password-1" }, NOW)).rejects.toThrow("Wrong email or password.");
    await expect(login(repo, { email, password: "new-long-password-2" }, NOW)).resolves.toBeDefined();
  });

  it("refuses a wrong current password and changes nothing", async () => {
    const { repo } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    const me = (await resolveSession(repo, token, NOW))!;
    await expect(changePassword(repo, me, token, { currentPassword: "nope-nope", newPassword: "new-long-password-2" })).rejects.toThrow(
      "Your current password is wrong.",
    );
    await expect(login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW)).resolves.toBeDefined();
  });

  it("updates the display name", async () => {
    const { repo } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    const me = (await resolveSession(repo, token, NOW))!;
    await updateName(repo, me, { name: "  Ada Lovelace " });
    expect((await resolveSession(repo, token, NOW))?.name).toBe("Ada Lovelace");
  });
});

describe("migrated accounts and sign-in", () => {
  it("a migrated account can only be claimed with its setup code, and only once", async () => {
    const claimable: UserDoc = {
      _id: "owner", orgId: "org-1", email: "owner@example.com", name: "Owner", passwordHash: null, claimable: true,
      createdAt: NOW, claimTokenHash: hashToken("setup-code-123"),
    };
    const { repo } = memoryRepo({ users: [claimable], orgs: [{ _id: "org-1", name: "Acme", kind: "organisation", joinMode: "domain", domain: "example.com", createdAt: NOW }], memberships: [{ _id: "owner:org-1", orgId: "org-1", userId: "owner", role: "admin", workspaceIds: [] }] });
    const base = { name: "Mallory", email: "owner@example.com", password: "long-password-1" };
    await expect(signUp(repo, base, NOW)).rejects.toThrow("setup code");
    await expect(signUp(repo, { ...base, claimCode: "wrong" }, NOW)).rejects.toThrow("not valid");
    await expect(signUp(repo, { ...base, claimCode: "setup-code-123" }, NOW)).resolves.toBeDefined();
    await expect(signUp(repo, { ...base, claimCode: "setup-code-123" }, NOW)).rejects.toThrow("already exists");
  });

  it("signs in to a valid membership when the home organisation is gone", async () => {
    const user: UserDoc = { _id: "u1", orgId: "org-home", email: "u1@example.com", name: "U", passwordHash: null, claimable: false, createdAt: NOW };
    const { repo, users } = memoryRepo({
      users: [user],
      orgs: [{ _id: "org-other", name: "Other", kind: "organisation", joinMode: "open", domain: null, createdAt: NOW }],
      memberships: [{ _id: "u1:org-other", orgId: "org-other", userId: "u1", role: "member", workspaceIds: [] }],
    });
    users.set("u1", { ...users.get("u1")!, passwordHash: await hashPassword("long-password-1") });
    const { token } = await login(repo, { email: "u1@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).toMatchObject({ orgId: "org-other", role: "member" });
  });
});

describe("review round 2: races and memberships", () => {
  it("two password changes from the same old password: one wins, the other is refused", async () => {
    const { repo } = memoryRepo();
    const { token: a } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    const { token: b } = await login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW);
    const me = (await resolveSession(repo, a, NOW))!;
    const input = { currentPassword: "long-password-1", newPassword: "new-long-password-2" };
    const results = await Promise.allSettled([changePassword(repo, me, a, input), changePassword(repo, me, b, { ...input, newPassword: "other-long-password-3" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: expect.stringContaining("changed somewhere else") } });
  });

  it("a session from an earlier membership stops working when the person is removed and re-added", async () => {
    const { repo, memberships } = memoryRepo();
    const { token } = await signUp(repo, { name: "Ada", orgName: "Acme", email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).not.toBeNull();
    for (const [k, m] of memberships) memberships.set(k, { ...m, generation: "rejoined" });
    expect(await resolveSession(repo, token, NOW)).toBeNull();
  });

  it("switching organisation moves the session and ends the old one", async () => {
    const user: UserDoc = { _id: "u1", orgId: "org-a", email: "u1@example.com", name: "U", passwordHash: null, claimable: false, createdAt: NOW };
    const orgs: OrgDoc[] = [
      { _id: "org-a", name: "A", kind: "organisation", joinMode: "open", domain: null, createdAt: NOW },
      { _id: "org-b", name: "B", kind: "organisation", joinMode: "open", domain: null, createdAt: NOW },
    ];
    const { repo, users } = memoryRepo({
      users: [user], orgs,
      memberships: [
        { _id: "u1:org-a", orgId: "org-a", userId: "u1", role: "admin", workspaceIds: [], generation: "a" },
        { _id: "u1:org-b", orgId: "org-b", userId: "u1", role: "member", workspaceIds: [], generation: "b" },
      ],
    });
    users.set("u1", { ...users.get("u1")!, passwordHash: await hashPassword("long-password-1") });
    const { token } = await login(repo, { email: "u1@example.com", password: "long-password-1" }, NOW);
    expect(await organisationsOf(repo, "u1")).toEqual([{ id: "org-a", name: "A", role: "admin" }, { id: "org-b", name: "B", role: "member" }]);
    const { token: next } = await switchOrganisation(repo, "u1", token, { orgId: "org-b" }, NOW);
    expect(await resolveSession(repo, next, NOW)).toMatchObject({ orgId: "org-b", role: "member" });
    expect(await resolveSession(repo, token, NOW)).toBeNull();
    await expect(switchOrganisation(repo, "u1", next, { orgId: "org-x" }, NOW)).rejects.toThrow("not a member");
  });
});

describe("suspended and banned accounts", () => {
  it("a suspended account cannot sign in, and a live session stops working at once", async () => {
    const { repo, users } = memoryRepo();
    await signedInAdmin(repo);
    const { token } = await login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).not.toBeNull();
    const ada = [...users.values()].find((u) => u.email === "ada@example.com")!;
    users.set(ada._id, { ...ada, status: "suspended", statusReason: "testing" });
    expect(await resolveSession(repo, token, NOW)).toBeNull();
    await expect(login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW)).rejects.toMatchObject({ status: 403 });
  });

  it("a banned account gets the ban message, and a wrong password still gets the generic one", async () => {
    const { repo, users } = memoryRepo();
    await signedInAdmin(repo);
    const ada = [...users.values()].find((u) => u.email === "ada@example.com")!;
    users.set(ada._id, { ...ada, status: "banned" });
    await expect(login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW)).rejects.toThrow("This account has been banned.");
    await expect(login(repo, { email: "ada@example.com", password: "wrong-password" }, NOW)).rejects.toThrow("Wrong email or password.");
  });

  it("only the platform-admin flag set by the script shows the admin console", async () => {
    const { repo, users } = memoryRepo();
    const ada = await signedInAdmin(repo);
    expect(ada.superAdmin).toBe(false);
    const user = [...users.values()].find((u) => u.email === "ada@example.com")!;
    users.set(user._id, { ...user, platformRole: "superadmin" });
    const { token } = await login(repo, { email: "ada@example.com", password: "long-password-1" }, NOW);
    expect(await resolveSession(repo, token, NOW)).toMatchObject({ superAdmin: true });
  });
});

