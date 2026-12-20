import { NextResponse } from "next/server";
import { createRateLimiter, normaliseEmail, sessionExpiresAt } from "@/lib/cloud/auth";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { requestMeta, saveEventSafely } from "@/lib/cloud/events";
import { cloudRepo } from "@/lib/cloud/repo";
import { sessionCookie } from "@/lib/cloud/session";
import { AuthError, login, resolveSession } from "@/lib/cloud/service";

// Per server instance: ten attempts per email per 15 minutes. Each Vercel instance counts on its own.
const limit = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });

export async function POST(request: Request) {
  let email = "";
  try {
    const body = await readJson(request);
    email = typeof body === "object" && body && "email" in body && typeof body.email === "string" ? normaliseEmail(body.email) : "";
    if (!limit.hit(email || "unknown")) throw new AuthError("Too many attempts. Try again in a few minutes.", 429);
    const now = new Date();
    const repo = await cloudRepo();
    const { token } = await login(repo, body, now);
    const who = await resolveSession(repo, token, now);
    if (who) await saveEventSafely({ userId: who.userId, orgId: who.orgId, kind: "login", ...requestMeta(request), at: now });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie(token, sessionExpiresAt(now)));
    return response;
  } catch (error) {
    // A wrong password for a real account is recorded against that account, for the activity log.
    if (error instanceof AuthError && error.status === 401 && email) {
      const user = await (await cloudRepo()).userByEmail(email).catch(() => null);
      if (user) await saveEventSafely({ userId: user._id, kind: "login_failed", ...requestMeta(request) });
    }
    return errorResponse(error);
  }
}
