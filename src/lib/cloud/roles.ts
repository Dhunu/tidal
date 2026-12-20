import type { Db } from "mongodb";
import {
  PERMISSION_KEYS, PREDEFINED_ROLES, CUSTOM_ROLE_NAME_MAX, grantsOf, isPredefinedRole, type PermissionKey,
} from "@/lib/permissions";

/** A custom role, per organisation. Predefined roles are not stored. */
export type RoleDoc = { _id: string; orgId: string; name: string; nameKey: string; permissions: string[]; createdAt: Date; updatedAt: Date };

export type RoleView = { id: string; name: string; summary: string; predefined: boolean; permissions: PermissionKey[] };

/** Reads one custom role of the organisation. Predefined ids never reach it. */
export type RoleLookup = (roleId: string) => Promise<{ permissions: readonly string[] } | null>;

export const customRoleLookup = (db: Db, orgId: string): RoleLookup => {
  const roles = db.collection<RoleDoc>("roles");
  return (roleId) => roles.findOne({ _id: roleId, orgId });
};

/** What a role grants. A deleted or unknown role grants nothing. */
export async function grantsFor(roleId: string, lookup: RoleLookup): Promise<Set<PermissionKey>> {
  return grantsOf(roleId, isPredefinedRole(roleId) ? null : await lookup(roleId));
}

/** Names are unique per organisation, ignoring case, and cannot reuse a predefined role's name. */
export const roleNameKey = (name: string) => name.trim().toLowerCase();
export const PREDEFINED_NAME_KEYS = new Set(Object.values(PREDEFINED_ROLES).map((r) => roleNameKey(r.name)));

/** The trimmed name, or null when it is empty or too long. */
export function validRoleName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > CUSTOM_ROLE_NAME_MAX) return null;
  return trimmed;
}

export const toRoleView = (r: RoleDoc): RoleView => ({
  id: r._id, name: r.name, summary: "", predefined: false,
  permissions: PERMISSION_KEYS.filter((k) => r.permissions.includes(k)),
});

/** Predefined roles first, in their fixed order, then custom roles by name. */
export async function listRoles(db: Db, orgId: string): Promise<RoleView[]> {
  const custom = await db.collection<RoleDoc>("roles").find({ orgId }).sort({ nameKey: 1 }).toArray();
  const predefined = (Object.keys(PREDEFINED_ROLES) as (keyof typeof PREDEFINED_ROLES)[]).map((id) => ({
    id, name: PREDEFINED_ROLES[id].name, summary: PREDEFINED_ROLES[id].summary, predefined: true,
    permissions: [...PREDEFINED_ROLES[id].permissions],
  }));
  return [...predefined, ...custom.map(toRoleView)];
}

/** Ids of every role in the organisation that grants `key`, predefined or custom. */
export async function roleIdsGranting(db: Db, orgId: string, key: PermissionKey): Promise<string[]> {
  const predefined = (Object.keys(PREDEFINED_ROLES) as (keyof typeof PREDEFINED_ROLES)[])
    .filter((id) => (PREDEFINED_ROLES[id].permissions as readonly string[]).includes(key));
  const custom = await db.collection<RoleDoc>("roles").find({ orgId, permissions: key }, { projection: { _id: 1 } }).toArray();
  return [...predefined, ...custom.map((r) => r._id)];
}
