/** The Atlas data model. Pure data: no connection here, so it can be tested offline. */

export const COLLECTIONS = [
  "orgs", "users", "memberships", "workspaces", "statuses", "periods", "projects", "tags",
  "tasks", "comments", "activity", "invites", "apiTokens", "webhooks", "sessions", "automations", "roles", "adminAudit",
  "reports", "userEvents", "orgBans",
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

export type IndexSpec = {
  key: Record<string, 1 | -1>;
  name: string;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
  /** Activity records expire on their own: MongoDB deletes a document once its expiresAt has passed. */
  expireAfterSeconds?: number;
};

const BY_UPDATED: IndexSpec = { key: { orgId: 1, updatedAt: -1 }, name: "org_updated" };
const BY_WORKSPACE: IndexSpec = { key: { orgId: 1, workspaceId: 1 }, name: "org_workspace" };
/** Global, not per org: one person, one login. */
/** One entry per sequence number per org. Two writers racing for the same number fail, and the loser retries. */
const ACTIVITY_SEQ: IndexSpec = { key: { orgId: 1, seq: 1 }, name: "org_seq", unique: true };
/** Unique only for real addresses: users without an email (ex-SQLite members) store null and never collide. */
export const EMAIL_UNIQUE_INDEX = "email_unique_when_set";
const EMAIL_UNIQUE: IndexSpec = {
  key: { email: 1 },
  name: EMAIL_UNIQUE_INDEX,
  unique: true,
  partialFilterExpression: { email: { $type: "string" } },
};

/** Custom role names are unique per organisation, ignoring case (nameKey is the lowercased name). */
const ROLE_NAME: IndexSpec = { key: { orgId: 1, nameKey: 1 }, name: "org_role_name_unique", unique: true };

/** Platform-wide collections, read only by the platform admin. They are exempt from the per-org index rules. */
/** Reports and activity span organisations, so they are read by the platform admin only. */
export const PLATFORM_COLLECTIONS: readonly CollectionName[] = ["adminAudit", "reports", "userEvents"];

/** Audit rows have no updatedAt; the log is read newest first. */
const ADMIN_AUDIT_TIME: IndexSpec = { key: { at: -1 }, name: "at_desc" };

/** Open reports, newest first, for the admin queue. */
const REPORT_QUEUE: IndexSpec = { key: { status: 1, createdAt: -1 }, name: "status_created" };
const EVENT_BY_USER: IndexSpec = { key: { userId: 1, at: -1 }, name: "user_at" };
const EVENT_EXPIRY: IndexSpec = { key: { expiresAt: 1 }, name: "expires_ttl", expireAfterSeconds: 0 };
/** One ban per person per organisation. */
const ORG_BAN: IndexSpec = { key: { orgId: 1, userId: 1 }, name: "org_user_unique", unique: true };

const WORKSPACE_SCOPED: readonly CollectionName[] = ["workspaces", "statuses", "periods", "projects", "tags", "tasks", "comments", "activity"];

export const INDEXES: Record<CollectionName, IndexSpec[]> = Object.fromEntries(
  COLLECTIONS.map((name) => {
    const specs = WORKSPACE_SCOPED.includes(name) ? [BY_UPDATED, BY_WORKSPACE] : [BY_UPDATED];
    if (name === "activity") return [name, [BY_UPDATED, ACTIVITY_SEQ]];
    if (name === "roles") return [name, [BY_UPDATED, ROLE_NAME]];
    if (name === "adminAudit") return [name, [ADMIN_AUDIT_TIME]];
    if (name === "reports") return [name, [REPORT_QUEUE]];
    if (name === "userEvents") return [name, [EVENT_BY_USER, EVENT_EXPIRY]];
    if (name === "orgBans") return [name, [BY_UPDATED, ORG_BAN]];
    return [name, name === "users" ? [...specs, EMAIL_UNIQUE] : specs];
  }),
) as Record<CollectionName, IndexSpec[]>;

/** Soft delete: documents get deletedAt instead of being removed. Every read starts from this. */
export function liveFilter(orgId: string) {
  return { orgId, deletedAt: null };
}
