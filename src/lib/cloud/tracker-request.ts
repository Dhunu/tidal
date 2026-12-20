import { NextResponse } from "next/server";
import { AuthError } from "@/lib/cloud/service";
import { getDb } from "@/lib/cloud/mongo";
import { RuleError, type Actor, type Tracker, tracker } from "@/lib/cloud/tracker";
import { currentUser } from "@/lib/cloud/session";
import type { Role } from "@/lib/cloud/invites";
import { publishChange } from "@/lib/cloud/realtime";
import type { Db } from "mongodb";

/** Runs one tracker call as the signed-in person. Throws AuthError when nobody is signed in. */
export async function withTracker<T>(run: (t: Tracker) => Promise<T>): Promise<T> {
  const me = await currentUser();
  if (!me) throw new AuthError("Log in first.", 401);
  const db: Db = await getDb();
  const membership = await db
    .collection<{ role: Role; workspaceIds: string[] }>("memberships")
    .findOne({ orgId: me.orgId, userId: me.userId });
  if (!membership) throw new AuthError("Log in first.", 401);
  const actor: Actor = { userId: me.userId, orgId: me.orgId, role: me.role, workspaceIds: membership.workspaceIds };
  return run(publishWrites(tracker(db, actor), me.orgId));
}

// shortcut: a write is recognised by its method name prefix, so a new write method must start with one of these words or it won't publish
const WRITE = /^(create|update|delete|add|set|rename|remove|transfer|revoke|report)/;

/** Tells open boards to reload after each successful write. Reads pass through untouched. */
function publishWrites(t: Tracker, orgId: string): Tracker {
  return new Proxy(t, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function" || typeof prop !== "string" || !WRITE.test(prop)) return value;
      return async (...args: unknown[]) => {
        const result = await value.apply(target, args);
        await publishChange(orgId);
        return result;
      };
    },
  });
}

/** Maps the tracker's errors to HTTP. Rule refusals are 409 with the message shown to the user. */
export function trackerErrorResponse(error: unknown): NextResponse {
  if (error instanceof RuleError) return NextResponse.json({ error: error.message }, { status: 409 });
  if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("tracker request failed:", error instanceof Error ? error.name : "unknown");
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 });
}
