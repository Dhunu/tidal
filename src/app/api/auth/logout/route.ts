import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { requestMeta, saveEventSafely } from "@/lib/cloud/events";
import { cloudRepo } from "@/lib/cloud/repo";
import { SESSION_COOKIE, sessionCookie } from "@/lib/cloud/session";
import { logout, resolveSession } from "@/lib/cloud/service";

export async function POST(request: Request) {
  try {
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE)?.value ?? null;
    const repo = await cloudRepo();
    const who = await resolveSession(repo, token, new Date());
    await logout(repo, token);
    if (who) await saveEventSafely({ userId: who.userId, orgId: who.orgId, kind: "logout", ...requestMeta(request) });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie(null, null));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
