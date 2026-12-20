// Pure data: imported by the server (tracker, service) and by the Team page. Keep it free of server code.
// Same model as acme-brand-v2: a role is a list of permission keys. Predefined roles are fixed;
// custom roles are stored per organisation and edited with a checklist. A key can need others (prerequisites).

export const PERMISSION_KEYS = [
  "read",
  "comment",
  "edit",
  "manage_workspaces",
  "manage_automations",
  "see_all_workspaces",
  "manage_team",
  "manage_roles",
] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_META: Record<PermissionKey, { label: string; action: string; requires: readonly PermissionKey[] }> = {
  read: { label: "See workspaces they can access, and their tasks", action: "read tasks", requires: [] },
  comment: { label: "Comment on tasks", action: "comment", requires: ["read"] },
  edit: { label: "Create and change tasks, projects and tags", action: "change tasks, projects or tags", requires: ["read"] },
  manage_workspaces: { label: "Create, rename and archive workspaces", action: "change workspaces", requires: ["read"] },
  manage_automations: { label: "Create and delete automations", action: "manage automations", requires: ["read"] },
  see_all_workspaces: { label: "See every workspace, not only the ones they are added to", action: "see every workspace", requires: ["read"] },
  manage_team: { label: "Invite people, change roles and access, remove people", action: "manage the team", requires: ["read"] },
  manage_roles: { label: "Create, edit and delete custom roles", action: "manage roles", requires: ["manage_team"] },
};

export const PREDEFINED_ROLES = {
  admin: {
    name: "Admin",
    summary: "Runs the organisation. Sees every workspace, manages the team, roles and automations.",
    permissions: PERMISSION_KEYS,
  },
  manager: {
    name: "Manager",
    summary: "Runs day-to-day work across every workspace: tasks, projects, tags, workspaces and automations. Cannot manage the team or roles.",
    permissions: ["read", "comment", "edit", "manage_workspaces", "manage_automations", "see_all_workspaces"],
  },
  member: {
    name: "Member",
    summary: "Works in the workspaces they are added to: tasks, projects, tags.",
    permissions: ["read", "comment", "edit"],
  },
  guest: {
    name: "Guest",
    summary: "Can read and comment in their workspaces, but cannot change tasks or projects.",
    permissions: ["read", "comment"],
  },
  viewer: {
    name: "Viewer",
    summary: "Read-only access to their workspaces.",
    permissions: ["read"],
  },
} as const satisfies Record<string, { name: string; summary: string; permissions: readonly PermissionKey[] }>;

export type PredefinedRoleId = keyof typeof PREDEFINED_ROLES;

export const CUSTOM_ROLE_NAME_MAX = 40;

export function isPredefinedRole(id: string): id is PredefinedRoleId {
  return Object.prototype.hasOwnProperty.call(PREDEFINED_ROLES, id);
}

/** Adds every prerequisite, directly or through another prerequisite. Keeps PERMISSION_KEYS order. */
export function withPrerequisites(keys: readonly PermissionKey[]): PermissionKey[] {
  const out = new Set<PermissionKey>(keys);
  let grew = true;
  while (grew) {
    grew = false;
    for (const k of [...out]) {
      for (const req of PERMISSION_META[k].requires) {
        if (!out.has(req)) { out.add(req); grew = true; }
      }
    }
  }
  return PERMISSION_KEYS.filter((k) => out.has(k));
}

/** Ticking a key ticks what it needs. Unticking a key unticks everything that needs it. */
export function togglePermission(current: readonly PermissionKey[], key: PermissionKey): PermissionKey[] {
  if (!current.includes(key)) return withPrerequisites([...current, key]);
  const out = new Set<PermissionKey>(current);
  out.delete(key);
  let shrank = true;
  while (shrank) {
    shrank = false;
    for (const k of [...out]) {
      if (PERMISSION_META[k].requires.some((req) => !out.has(req))) { out.delete(k); shrank = true; }
    }
  }
  return PERMISSION_KEYS.filter((k) => out.has(k));
}

/** The keys a role grants. Unknown ids and unknown custom keys grant nothing (fail closed). */
export function grantsOf(roleId: string, custom: { permissions: readonly string[] } | null): Set<PermissionKey> {
  if (isPredefinedRole(roleId)) return new Set(PREDEFINED_ROLES[roleId].permissions);
  if (!custom) return new Set();
  return new Set(custom.permissions.filter((p): p is PermissionKey => (PERMISSION_KEYS as readonly string[]).includes(p)));
}

export function hasPermission(permissions: readonly string[], key: PermissionKey): boolean {
  return permissions.includes(key);
}
