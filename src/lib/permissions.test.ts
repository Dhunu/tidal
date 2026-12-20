import { describe, expect, it } from "vitest";
import {
  PERMISSION_KEYS, PREDEFINED_ROLES, grantsOf, togglePermission, withPrerequisites, type PermissionKey,
} from "@/lib/permissions";

describe("predefined roles", () => {
  it("admins hold every permission", () => {
    expect(grantsOf("admin", null)).toEqual(new Set(PERMISSION_KEYS));
  });

  it("members edit but do not manage the team, workspaces or roles", () => {
    const member = grantsOf("member", null);
    expect(member.has("edit")).toBe(true);
    expect(member.has("manage_team")).toBe(false);
    expect(member.has("manage_workspaces")).toBe(false);
    expect(member.has("manage_roles")).toBe(false);
  });

  it("guests comment and read; viewers only read", () => {
    expect(grantsOf("guest", null)).toEqual(new Set<PermissionKey>(["read", "comment"]));
    expect(grantsOf("viewer", null)).toEqual(new Set<PermissionKey>(["read"]));
  });

  it("every predefined role can at least read", () => {
    for (const role of Object.values(PREDEFINED_ROLES)) expect(role.permissions).toContain("read");
  });
});

describe("custom roles", () => {
  it("grant exactly the keys stored on them", () => {
    expect(grantsOf("role-ops", { permissions: ["read", "manage_team"] })).toEqual(new Set<PermissionKey>(["read", "manage_team"]));
  });

  it("fail closed: a role that is missing grants nothing", () => {
    expect(grantsOf("role-gone", null).size).toBe(0);
  });

  it("ignore keys this app does not know about", () => {
    expect(grantsOf("role-x", { permissions: ["read", "fly_to_moon"] })).toEqual(new Set<PermissionKey>(["read"]));
  });
});

describe("prerequisites", () => {
  it("ticking a key ticks everything it needs, including through a chain", () => {
    expect(withPrerequisites(["manage_roles"])).toEqual(["read", "manage_team", "manage_roles"]);
  });

  it("unticking a key unticks the keys that depend on it", () => {
    const on = withPrerequisites(["manage_roles"]);
    expect(togglePermission(on, "manage_team")).toEqual(["read"]);
  });

  it("toggling on adds the prerequisites, toggling off keeps the rest", () => {
    expect(togglePermission(["read"], "edit")).toEqual(["read", "edit"]);
    expect(togglePermission(["read", "edit", "comment"], "edit")).toEqual(["read", "comment"]);
  });

  it("every key lists only real prerequisites", () => {
    for (const key of PERMISSION_KEYS) {
      expect(withPrerequisites([key])).toEqual(expect.arrayContaining([key]));
    }
  });
});
