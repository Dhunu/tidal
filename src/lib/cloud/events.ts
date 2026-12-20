import { createHmac, randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { env } from "@/lib/env";
import { getDb } from "@/lib/cloud/mongo";

/** Sign-in activity for the platform admin. Metadata only: never ticket or comment text. */

export const EVENT_KINDS = ["login", "login_failed", "logout", "password_changed", "invite_accepted"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_KEEP_DAYS = 90;
type EventDoc = {
  _id: string; userId: string; orgId: string | null; kind: EventKind; at: Date;
  ipHash: string | null; userAgentHash: string | null; expiresAt: Date;
};

/**
 * A keyed hash, so two events from the same address can be matched without keeping the address.
 * Without SESSION_SECRET nothing is kept: an unkeyed hash of an IPv4 address is easy to reverse.
 */
export function keyedHash(value: string | null | undefined): string | null {
  const key = env().SESSION_SECRET;
  if (!value || !key) return null;
  return createHmac("sha256", key).update(value).digest("hex");
}

export async function recordEvent(
  db: Db,
  input: { userId: string; orgId?: string | null; kind: EventKind; ip?: string | null; userAgent?: string | null; at?: Date },
): Promise<void> {
  const at = input.at ?? new Date();
  await db.collection<EventDoc>("userEvents").insertOne({
    _id: randomUUID(), userId: input.userId, orgId: input.orgId ?? null, kind: input.kind, at,
    ipHash: keyedHash(input.ip), userAgentHash: keyedHash(input.userAgent),
    expiresAt: new Date(at.getTime() + EVENT_KEEP_DAYS * 24 * 60 * 60 * 1000),
  });
}

/** The address and browser a request came from, read from headers. Only used for hashing. */
export function requestMeta(request: Request): { ip: string | null; userAgent: string | null } {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  return { ip: forwarded, userAgent: request.headers.get("user-agent") };
}

export type ActivityRow = { id: string; at: string; kind: EventKind; orgName: string | null };

export async function recentEvents(db: Db, userId: string, limit = 50): Promise<ActivityRow[]> {
  const rows = await db.collection<{ _id: string; at: Date; kind: EventKind; orgId: string | null }>("userEvents")
    .find({ userId }).sort({ at: -1 }).limit(limit).toArray();
  const orgIds = [...new Set(rows.map((r) => r.orgId).filter((x): x is string => !!x))];
  const orgs = orgIds.length ? await db.collection<{ _id: string; name: string }>("orgs").find({ _id: { $in: orgIds } }).toArray() : [];
  const names = new Map(orgs.map((o) => [o._id, o.name]));
  return rows.map((r) => ({
    id: r._id, at: new Date(r.at).toISOString(), kind: r.kind, orgName: r.orgId ? names.get(r.orgId) ?? "Unknown" : null,
  }));
}

/** Records an event without ever failing the request it belongs to. */
export async function saveEventSafely(input: Parameters<typeof recordEvent>[1]): Promise<void> {
  try {
    await recordEvent(await getDb(), input);
  } catch {
    // The activity log is secondary: a failed write is not worth failing a sign-in for.
  }
}
