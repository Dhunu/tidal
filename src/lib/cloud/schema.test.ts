import { describe, expect, it } from "vitest";
import { COLLECTIONS, EMAIL_UNIQUE_INDEX, INDEXES, PLATFORM_COLLECTIONS, liveFilter } from "@/lib/cloud/schema";

describe("Atlas collections", () => {
  it("has the collections from the plan plus tags, sessions and automations", () => {
    expect(COLLECTIONS).toEqual(expect.arrayContaining([
      "orgs", "users", "memberships", "workspaces", "statuses", "periods", "projects",
      "tasks", "comments", "activity", "invites", "apiTokens", "webhooks", "tags", "sessions", "automations", "roles", "adminAudit",
    ]));
    expect(COLLECTIONS).toHaveLength(21);
    expect(COLLECTIONS).toEqual(expect.arrayContaining(["reports", "userEvents", "orgBans"]));
    for (const name of COLLECTIONS) expect(INDEXES[name].length).toBeGreaterThan(0);
  });

  it("starts every index with orgId, so no query scans the whole database", () => {
    for (const name of COLLECTIONS) {
      if (PLATFORM_COLLECTIONS.includes(name)) continue; // read by the platform admin only, newest first
      for (const index of INDEXES[name]) {
        if (index.name === EMAIL_UNIQUE_INDEX) continue; // global on purpose: one login per email
        expect(Object.keys(index.key)[0]).toBe("orgId");
      }
    }
  });

  it("indexes orgId+updatedAt everywhere and orgId+workspaceId where a workspace applies", () => {
    for (const name of COLLECTIONS) {
      if (PLATFORM_COLLECTIONS.includes(name)) continue;
      expect(INDEXES[name].some((i) => JSON.stringify(i.key) === '{"orgId":1,"updatedAt":-1}')).toBe(true);
    }
    expect(INDEXES.tasks.some((i) => JSON.stringify(i.key) === '{"orgId":1,"workspaceId":1}')).toBe(true);
    expect(INDEXES.projects.some((i) => JSON.stringify(i.key) === '{"orgId":1,"workspaceId":1}')).toBe(true);
  });

  it("makes email unique across the users collection", () => {
    expect(INDEXES.users).toContainEqual(
      expect.objectContaining({ key: { email: 1 }, unique: true, partialFilterExpression: { email: { $type: "string" } } }),
    );
  });

  it("soft delete filters out deleted documents for one org", () => {
    expect(liveFilter("org-1")).toEqual({ orgId: "org-1", deletedAt: null });
  });
});

describe("activity and reports", () => {
  it("activity expires after its expiresAt date, on its own", () => {
    expect(INDEXES.userEvents).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });

  it("reports and activity are platform-wide, org bans are per organisation", () => {
    expect(PLATFORM_COLLECTIONS).toEqual(expect.arrayContaining(["reports", "userEvents"]));
    expect(PLATFORM_COLLECTIONS).not.toContain("orgBans");
    expect(INDEXES.orgBans).toContainEqual(expect.objectContaining({ key: { orgId: 1, userId: 1 }, unique: true }));
  });
});
