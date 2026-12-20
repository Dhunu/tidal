import { describe, expect, it } from "vitest";
import { inviteExpiresAt, inviteStatus, newInviteToken } from "@/lib/cloud/invites";

describe("invites", () => {
  it("lasts 7 days", () => {
    expect(inviteExpiresAt(new Date("2026-01-01T00:00:00Z")).toISOString()).toBe("2026-01-08T00:00:00.000Z");
  });

  it("is usable once: a used invite is refused", () => {
    const now = new Date("2026-01-02T00:00:00Z");
    const invite = { expiresAt: inviteExpiresAt(new Date("2026-01-01T00:00:00Z")), usedAt: null };
    expect(inviteStatus(invite, now)).toBe("ok");
    expect(inviteStatus({ ...invite, usedAt: now }, now)).toBe("used");
  });

  it("refuses an expired invite", () => {
    const invite = { expiresAt: new Date("2026-01-08T00:00:00Z"), usedAt: null };
    expect(inviteStatus(invite, new Date("2026-01-08T00:00:00Z"))).toBe("expired");
  });

  it("makes a long random token", () => {
    expect(newInviteToken().length).toBeGreaterThanOrEqual(43);
  });
});
