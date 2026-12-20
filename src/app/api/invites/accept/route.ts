import { NextResponse } from "next/server";
import { createRateLimiter, sessionExpiresAt } from "@/lib/cloud/auth";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { requestMeta, saveEventSafely } from "@/lib/cloud/events";
import { cloudRepo } from "@/lib/cloud/repo";
import { sessionCookie } from "@/lib/cloud/session";
import { AuthError, acceptInvite, resolveSession } from "@/lib/cloud/service";

// Per server instance: ten tries per invite link per 15 minutes, so a leaked link cannot be guessed at.
const limit = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const token = typeof body === "object" && body && "token" in body && typeof body.token === "string" ? body.token : "";
    if (!token || !limit.hit(token)) throw new AuthError("Too many attempts. Try again in a few minutes.", 429);
    const now = new Date();
    const repo = await cloudRepo();
    const { token: session } = await acceptInvite(repo, token, body, now);
    const who = await resolveSession(repo, session, now);
    if (who) await saveEventSafely({ userId: who.userId, orgId: who.orgId, kind: "invite_accepted", ...requestMeta(request), at: now });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie(session, sessionExpiresAt(now)));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
