import { describe, expect, it } from "vitest";
import {
  canJoinByEmail,
  createRateLimiter,
  emailDomain,
  hashPassword,
  hashToken,
  isSessionExpired,
  newSessionToken,
  normaliseEmail,
  sessionExpiresAt,
  verifyPassword,
} from "@/lib/cloud/auth";

describe("passwords", () => {
  it("hashes with argon2id and verifies only the right password", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(hash, "correct horse battery")).toBe(true);
    expect(await verifyPassword(hash, "wrong password")).toBe(false);
  });

  it("salts each hash, so the same password never gives the same hash", async () => {
    expect(await hashPassword("same-password")).not.toBe(await hashPassword("same-password"));
  });

  it("returns false for a malformed stored hash instead of throwing", async () => {
    expect(await verifyPassword("not-a-hash", "anything")).toBe(false);
  });
});

describe("sessions", () => {
  it("gives a random token and stores only its hash", () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(a)).not.toBe(a);
    expect(hashToken(a)).toBe(hashToken(a));
  });

  it("expires 30 days after issue", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const expires = sessionExpiresAt(now);
    expect(expires.toISOString()).toBe("2026-01-31T00:00:00.000Z");
    expect(isSessionExpired(expires, new Date("2026-01-30T23:59:59Z"))).toBe(false);
    expect(isSessionExpired(expires, expires)).toBe(true);
  });
});

describe("org domain lock", () => {
  it("normalises email case and spaces", () => {
    expect(normaliseEmail("  Pat@example.com ")).toBe("pat@example.com");
    expect(emailDomain("a@example.com")).toBe("example.com");
  });

  it("lets only the locked domain join a domain org", () => {
    const org = { mode: "domain" as const, domain: "example.com" };
    expect(canJoinByEmail(org, "pat@example.com")).toBe(true);
    expect(canJoinByEmail(org, "pat@example.com.evil.io")).toBe(false);
    expect(canJoinByEmail(org, "pat@gmail.com")).toBe(false);
  });

  it("lets anyone join an open org", () => {
    expect(canJoinByEmail({ mode: "open", domain: null }, "anyone@example.org")).toBe(true);
  });
});

describe("rate limiter", () => {
  it("allows the limit, then blocks until the window passes", () => {
    let now = 0;
    const limit = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
    expect(limit.hit("k")).toBe(true);
    expect(limit.hit("k")).toBe(true);
    expect(limit.hit("k")).toBe(false);
    expect(limit.hit("other")).toBe(true);
    now = 1000;
    expect(limit.hit("k")).toBe(true);
  });
});
