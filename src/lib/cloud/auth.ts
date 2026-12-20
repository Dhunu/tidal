import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

// argon2id with the library's defaults (OWASP-level memory and time cost).
export function hashPassword(password: string): Promise<string> {
  return hash(password, { algorithm: 2 });
}

/** Returns false, never throws, for a malformed stored hash. */
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

/** The cookie carries this token; the database keeps only hashToken(token). */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const SESSION_DAYS = 30;
export function sessionExpiresAt(now: Date): Date {
  return new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
}

export function isSessionExpired(expiresAt: Date, now: Date): boolean {
  return now.getTime() >= expiresAt.getTime();
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailDomain(email: string): string {
  return normaliseEmail(email).split("@")[1] ?? "";
}

export type OrgJoinRule = { mode: "domain" | "open"; domain: string | null };

export function canJoinByEmail(org: OrgJoinRule, email: string): boolean {
  if (org.mode === "open") return true;
  return org.domain !== null && emailDomain(email) === org.domain.toLowerCase();
}

/** In-memory fixed window. Per server instance: on Vercel each instance keeps its own count. */
export function createRateLimiter({ limit, windowMs, now = () => Date.now() }: { limit: number; windowMs: number; now?: () => number }) {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    hit(key: string): boolean {
      const t = now();
      const entry = hits.get(key);
      if (!entry || t - entry.start >= windowMs) {
        hits.set(key, { start: t, count: 1 });
        return true;
      }
      if (entry.count >= limit) return false;
      entry.count += 1;
      return true;
    },
  };
}
