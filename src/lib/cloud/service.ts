import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  emailDomain,
  hashPassword,
  hashToken,
  isSessionExpired,
  newSessionToken,
  normaliseEmail,
  sessionExpiresAt,
  verifyPassword,
} from "@/lib/cloud/auth";
import { type Role, inviteExpiresAt, inviteStatus, newInviteToken } from "@/lib/cloud/invites";
import { PERMISSION_KEYS, PREDEFINED_ROLES, isPredefinedRole, type PermissionKey } from "@/lib/permissions";
import { grantsFor } from "@/lib/cloud/roles";

export class AuthError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type UserDoc = {
  _id: string; orgId: string; email: string | null; name: string;
  passwordHash: string | null; claimable: boolean; createdAt: Date;
  /** Hash of the one-time setup code for a migrated account. Consumed when the account is claimed. */
  claimTokenHash?: string | null;
  /** Bumped on every password change. A session only works while its version matches. */
  credentialVersion?: number;
  /** Missing means active. A suspended or banned account can't sign in and its sessions stop working. */
  status?: AccountStatus;
  statusReason?: string | null;
  statusChangedAt?: Date | null;
  /** Set by a script only (scripts/grant-superadmin.ts). Nothing in the app can grant it. */
  platformRole?: "superadmin" | null;
};
export type AccountStatus = "active" | "suspended" | "banned";
export type OrgKind = "organisation" | "personal";
export type OrgDoc = { _id: string; name: string; kind: OrgKind; joinMode: "domain" | "open"; domain: string | null; createdAt: Date };
/** generation is new each time someone joins, so a session from an earlier membership never works again. */
export type MembershipDoc = { _id: string; orgId: string; userId: string; role: Role; workspaceIds: string[]; generation?: string };
export type SessionDoc = {
  _id: string; userId: string; orgId: string; createdAt: Date; expiresAt: Date;
  credentialVersion?: number; membershipGeneration?: string;
};
export type InviteDoc = {
  _id: string; orgId: string; email: string; role: Role; invitedBy: string;
  createdAt: Date; expiresAt: Date; usedAt: Date | null;
};

/** Storage the rules need. Atlas implements it in repo-mongo.ts; tests use an in-memory one. */
export type AuthRepo = {
  userByEmail(email: string): Promise<UserDoc | null>;
  userById(id: string): Promise<UserDoc | null>;
  insertUser(user: UserDoc): Promise<void>;
  /** Sets the password and bumps credentialVersion, which ends every session that was issued before. */
  /** Replaces the hash only if it still equals expectedHash, and bumps credentialVersion. False when someone changed it first. */
  replacePassword(userId: string, expectedHash: string, passwordHash: string): Promise<boolean>;
  setName(userId: string, name: string): Promise<void>;
  /** Claims a migrated account with its setup code. Atomic: only one request can succeed. */
  claimAccount(userId: string, claimTokenHash: string, name: string, passwordHash: string): Promise<boolean>;
  membershipsOfUser(userId: string): Promise<MembershipDoc[]>;
  advanceSession(tokenHash: string, credentialVersion: number): Promise<void>;
  deleteSessionsOfUser(userId: string, keepTokenHash: string): Promise<void>;
  org(id: string): Promise<OrgDoc | null>;
  insertOrg(org: OrgDoc): Promise<void>;
  membership(userId: string, orgId: string): Promise<MembershipDoc | null>;
  membersOf(orgId: string): Promise<MembershipDoc[]>;
  /** True when the platform admin has blocked this person from the organisation. */
  orgBanned(orgId: string, userId: string): Promise<boolean>;
  insertMembership(m: MembershipDoc): Promise<void>;
  insertSession(s: SessionDoc): Promise<void>;
  session(tokenHash: string): Promise<SessionDoc | null>;
  deleteSession(tokenHash: string): Promise<void>;
  insertInvite(invite: InviteDoc): Promise<void>;
  invite(tokenHash: string): Promise<InviteDoc | null>;
  /** Atomically marks an unused invite as used. False if someone else got there first. */
  claimInvite(tokenHash: string, at: Date): Promise<boolean>;
  pendingInvites(orgId: string, now: Date): Promise<InviteDoc[]>;
  /** A custom role of the organisation. Predefined roles are never looked up. */
  customRole(orgId: string, roleId: string): Promise<{ name: string; permissions: string[] } | null>;
};

export type CurrentUser = {
  userId: string; name: string; email: string | null; orgId: string; orgName: string; orgKind: OrgKind;
  role: Role; roleName: string; permissions: PermissionKey[];
  /** The platform admin sees the admin console instead of the board. */
  superAdmin: boolean;
};

const emailSchema = z.preprocess(
  (v) => (typeof v === "string" ? normaliseEmail(v) : v),
  z.email("Enter a valid email."),
);
const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(200);
const nameSchema = z.string().trim().min(1, "Enter a name.").max(80);

const signUpSchema = z.object({
  name: nameSchema,
  // A one-person team is named after its owner; an organisation names itself.
  accountType: z.enum(["organisation", "personal"]).default("organisation"),
  orgName: z.string().trim().max(80).optional(),
  email: emailSchema,
  password: passwordSchema,
  /** Only for accounts an admin set up during the migration. */
  claimCode: z.string().max(200).optional(),
});
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1) });
const inviteSchema = z.object({ email: emailSchema, role: z.string().min(1, "Pick a role.").max(64) });
const acceptSchema = z.object({ name: z.string().trim().max(80).optional(), password: passwordSchema });

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new AuthError(result.error.issues[0]?.message ?? "Check the form.", 400);
  return result.data;
}

async function startSession(repo: AuthRepo, userId: string, orgId: string, now: Date, credentialVersion: number): Promise<string> {
  const token = newSessionToken();
  const membership = await repo.membership(userId, orgId);
  await repo.insertSession({
    _id: hashToken(token), userId, orgId, createdAt: now, expiresAt: sessionExpiresAt(now), credentialVersion,
    membershipGeneration: membership?.generation,
  });
  return token;
}

/** Creates an org with the caller as admin, or claims the account the migration left for the owner. */
export async function signUp(repo: AuthRepo, input: unknown, now: Date): Promise<{ token: string }> {
  const data = parse(signUpSchema, input);
  const existing = await repo.userByEmail(data.email);
  if (existing) {
    if (!existing.claimable || existing.passwordHash !== null) {
      throw new AuthError("An account with this email already exists. Log in instead.", 409);
    }
    // The setup code proves the person is the owner. It is used up in the same write that sets the password.
    if (!data.claimCode) throw new AuthError("This account was set up by an admin. Enter the setup code you were given.", 403);
    const claimed = await repo.claimAccount(existing._id, hashToken(data.claimCode), data.name, await hashPassword(data.password));
    if (!claimed) throw new AuthError("That setup code is not valid.", 403);
    return { token: await startSession(repo, existing._id, existing.orgId, now, existing.credentialVersion ?? 0) };
  }

  const personal = data.accountType === "personal";
  if (!personal && !data.orgName) throw new AuthError("Name your organisation.", 400);
  const orgId = randomUUID();
  const userId = randomUUID();
  await repo.insertOrg({
    _id: orgId,
    name: personal ? `${data.name}'s team` : (data.orgName as string),
    kind: personal ? "personal" : "organisation",
    joinMode: "domain",
    domain: personal ? null : emailDomain(data.email),
    createdAt: now,
  });
  await repo.insertUser({
    _id: userId, orgId, email: data.email, name: data.name,
    passwordHash: await hashPassword(data.password), claimable: false, createdAt: now,
  });
  await repo.insertMembership({ _id: `${userId}:${orgId}`, orgId, userId, role: "admin", workspaceIds: [], generation: randomUUID() });
  return { token: await startSession(repo, userId, orgId, now, 0) };
}

export async function login(repo: AuthRepo, input: unknown, now: Date): Promise<{ token: string }> {
  const data = parse(loginSchema, input);
  const user = await repo.userByEmail(data.email);
  const ok = user?.passwordHash ? await verifyPassword(user.passwordHash, data.password) : false;
  if (!user || !ok) throw new AuthError("Wrong email or password.", 401);
  if (user.status && user.status !== "active") throw new AuthError(accountBlockedMessage(user.status), 403);
  // Sign in to the home organisation if it still exists for this person, otherwise to any organisation they belong to.
  const memberships = await repo.membershipsOfUser(user._id);
  const home = memberships.find((m) => m.orgId === user.orgId) ?? memberships[0];
  if (!home) throw new AuthError("This account is not in any organisation.", 403);
  return { token: await startSession(repo, user._id, home.orgId, now, user.credentialVersion ?? 0) };
}

export async function logout(repo: AuthRepo, token: string | null): Promise<void> {
  if (token) await repo.deleteSession(hashToken(token));
}

/** Who a session cookie belongs to, or null. Expired sessions are removed when seen. */
export async function resolveSession(repo: AuthRepo, token: string | null, now: Date): Promise<CurrentUser | null> {
  if (!token) return null;
  const session = await repo.session(hashToken(token));
  if (!session) return null;
  if (isSessionExpired(session.expiresAt, now)) {
    await repo.deleteSession(session._id);
    return null;
  }
  const [user, org, membership] = await Promise.all([
    repo.userById(session.userId),
    repo.org(session.orgId),
    repo.membership(session.userId, session.orgId),
  ]);
  if (!user || !org || !membership) return null;
  if (user.status && user.status !== "active") return null;
  if ((session.credentialVersion ?? 0) !== (user.credentialVersion ?? 0)) return null;
  if ((session.membershipGeneration ?? null) !== (membership.generation ?? null)) return null;
  const role = await roleInfo(repo, org._id, membership.role);
  return {
    userId: user._id, name: user.name, email: user.email, orgId: org._id, orgName: org.name, orgKind: org.kind,
    role: membership.role, roleName: role.name, permissions: role.permissions,
    superAdmin: user.platformRole === "superadmin",
  };
}

export function accountBlockedMessage(status: AccountStatus): string {
  return status === "banned" ? "This account has been banned." : "This account is suspended. Ask the platform admin to restore it.";
}

/** Name and grants of a role. A custom role that was deleted has no name and grants nothing. */
export async function roleInfo(repo: AuthRepo, orgId: string, roleId: string): Promise<{ name: string; permissions: PermissionKey[] }> {
  const grants = await grantsFor(roleId, async (id) => repo.customRole(orgId, id));
  const name = isPredefinedRole(roleId) ? PREDEFINED_ROLES[roleId].name : ((await repo.customRole(orgId, roleId))?.name ?? "Unknown role");
  return { name, permissions: PERMISSION_KEYS.filter((k) => grants.has(k)) };
}

const profileSchema = z.object({ name: nameSchema });
const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(200),
  newPassword: passwordSchema,
});

/** Changes the display name shown to the team. */
export async function updateName(repo: AuthRepo, actor: CurrentUser, input: unknown): Promise<void> {
  const data = parse(profileSchema, input);
  await repo.setName(actor.userId, data.name);
}

/** Checks the current password, sets the new one, and signs out every other session. This session stays signed in. */
export async function changePassword(repo: AuthRepo, actor: CurrentUser, currentToken: string, input: unknown): Promise<void> {
  const data = parse(passwordChangeSchema, input);
  const user = await repo.userById(actor.userId);
  const ok = user?.passwordHash ? await verifyPassword(user.passwordHash, data.currentPassword) : false;
  if (!user || !ok) throw new AuthError("Your current password is wrong.", 400);
  // Only succeeds if the hash is still the one just verified. Two password changes at once cannot both win.
  const replaced = await repo.replacePassword(user._id, user.passwordHash!, await hashPassword(data.newPassword));
  if (!replaced) throw new AuthError("Your password was changed somewhere else. Log in again and retry.", 409);
  // Every older session is now stale. Keep this one by moving it to the new version.
  const fresh = await repo.userById(user._id);
  await repo.advanceSession(hashToken(currentToken), fresh?.credentialVersion ?? 0);
  await repo.deleteSessionsOfUser(actor.userId, hashToken(currentToken));
}

const switchSchema = z.object({ orgId: z.string().min(1).max(64) });

/** Organisations this person belongs to, for the profile page. */
export async function organisationsOf(repo: AuthRepo, userId: string) {
  const memberships = await repo.membershipsOfUser(userId);
  const orgs = await Promise.all(memberships.map((m) => repo.org(m.orgId)));
  return memberships.flatMap((m, i) => (orgs[i] ? [{ id: m.orgId, name: orgs[i]!.name, role: m.role }] : []));
}

/** Moves the signed-in person to another organisation they belong to, and ends the session they had before. */
export async function switchOrganisation(repo: AuthRepo, userId: string, currentToken: string, input: unknown, now: Date): Promise<{ token: string }> {
  const data = parse(switchSchema, input);
  if (!(await repo.membership(userId, data.orgId))) throw new AuthError("You are not a member of that organisation.", 403);
  const user = await repo.userById(userId);
  const token = await startSession(repo, userId, data.orgId, now, user?.credentialVersion ?? 0);
  await repo.deleteSession(hashToken(currentToken));
  return { token };
}

export function requireTeamManager(actor: CurrentUser): void {
  if (!actor.permissions.includes("manage_team")) throw new AuthError("Your role cannot manage the team.", 403);
}

const ONE_ADMIN = "This organisation already has an admin. Hand admin over from the People tab first.";
async function hasAdmin(repo: AuthRepo, orgId: string): Promise<boolean> {
  return (await repo.membersOf(orgId)).some((m) => m.role === "admin");
}

export async function createInvite(
  repo: AuthRepo, actor: CurrentUser, input: unknown, now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  requireTeamManager(actor);
  const data = parse(inviteSchema, input);
  if (!isPredefinedRole(data.role) && !(await repo.customRole(actor.orgId, data.role))) {
    throw new AuthError("That role doesn't exist.", 400);
  }
  if (data.role === "admin" && (await hasAdmin(repo, actor.orgId))) throw new AuthError(ONE_ADMIN, 409);
  const existing = await repo.userByEmail(data.email);
  if (existing && (await repo.membership(existing._id, actor.orgId))) {
    throw new AuthError("That person is already in this organisation.", 409);
  }
  const token = newInviteToken();
  const expiresAt = inviteExpiresAt(now);
  await repo.insertInvite({
    _id: hashToken(token), orgId: actor.orgId, email: data.email, role: data.role,
    invitedBy: actor.userId, createdAt: now, expiresAt, usedAt: null,
  });
  return { token, expiresAt };
}

/** What the invite page shows before the person signs in or creates an account. */
export async function inviteDetails(repo: AuthRepo, token: string, now: Date) {
  const invite = await repo.invite(hashToken(token));
  if (!invite) return { status: "invalid" as const };
  const org = await repo.org(invite.orgId);
  const status = inviteStatus(invite, now);
  return {
    status,
    email: invite.email,
    role: invite.role,
    roleName: (await roleInfo(repo, invite.orgId, invite.role)).name,
    orgName: org?.name ?? "",
    accountExists: (await repo.userByEmail(invite.email)) !== null,
  };
}

export async function acceptInvite(repo: AuthRepo, token: string, input: unknown, now: Date): Promise<{ token: string }> {
  const data = parse(acceptSchema, input);
  const invite = await repo.invite(hashToken(token));
  if (!invite) throw new AuthError("This invite link is not valid.", 404);
  const status = inviteStatus(invite, now);
  if (status === "used") throw new AuthError("This invite was already used.", 410);
  if (status === "expired") throw new AuthError("This invite has expired. Ask for a new one.", 410);
  if (!isPredefinedRole(invite.role) && !(await repo.customRole(invite.orgId, invite.role))) {
    throw new AuthError("This role no longer exists. Ask for a new invite.", 410);
  }
  // Checked again here: two invites for admin can be outstanding at once, and only the first one to be accepted wins.
  if (invite.role === "admin" && (await hasAdmin(repo, invite.orgId))) throw new AuthError(ONE_ADMIN, 409);

  const existing = await repo.userByEmail(invite.email);
  let userId: string;
  if (existing) {
    // The password is checked before the invite is used up, so a typo does not burn the link.
    const ok = existing.passwordHash ? await verifyPassword(existing.passwordHash, data.password) : false;
    if (!ok) throw new AuthError("Wrong password for this account.", 401);
    if (await repo.orgBanned(invite.orgId, existing._id)) throw new AuthError("You can't join this organisation. Ask an admin.", 403);
    userId = existing._id;
  } else {
    if (!data.name) throw new AuthError("Enter your name.", 400);
    userId = randomUUID();
  }

  if (!(await repo.claimInvite(hashToken(token), now))) {
    throw new AuthError("This invite was already used.", 410);
  }
  if (!existing) {
    await repo.insertUser({
      _id: userId, orgId: invite.orgId, email: invite.email, name: data.name ?? invite.email,
      passwordHash: await hashPassword(data.password), claimable: false, createdAt: now,
    });
  }
  if (!(await repo.membership(userId, invite.orgId))) {
    await repo.insertMembership({
      _id: `${userId}:${invite.orgId}`, orgId: invite.orgId, userId, role: invite.role, workspaceIds: [], generation: randomUUID(),
    });
  }
  return { token: await startSession(repo, userId, invite.orgId, now, existing?.credentialVersion ?? 0) };
}
