import type { Db } from "mongodb";
import { getDb } from "@/lib/cloud/mongo";
import { currentUser } from "@/lib/cloud/session";
import { requireSuperAdmin } from "@/lib/cloud/admin";
import { AuthError } from "@/lib/cloud/service";

/** Runs one admin call. The caller must be the platform admin, identified by the session cookie. */
export async function withAdmin<T>(run: (db: Db, actor: { userId: string; superAdmin: boolean }) => Promise<T>): Promise<T> {
  const me = await currentUser();
  if (!me) throw new AuthError("Log in first.", 401);
  requireSuperAdmin(me);
  return run(await getDb(), { userId: me.userId, superAdmin: me.superAdmin });
}
