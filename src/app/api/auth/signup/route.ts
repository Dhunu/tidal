import { NextResponse } from "next/server";
import { createRateLimiter, sessionExpiresAt } from "@/lib/cloud/auth";
import { clientKey, errorResponse, readJson } from "@/lib/cloud/http";
import { cloudRepo } from "@/lib/cloud/repo";
import { sessionCookie } from "@/lib/cloud/session";
import { AuthError, signUp } from "@/lib/cloud/service";

// Per server instance: five new organisations per IP per hour.
const limit = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

export async function POST(request: Request) {
  try {
    if (!limit.hit(clientKey(request))) throw new AuthError("Too many sign-ups from here. Try again later.", 429);
    const now = new Date();
    const { token } = await signUp(await cloudRepo(), await readJson(request), now);
    const response = NextResponse.json({ ok: true }, { status: 201 });
    response.cookies.set(sessionCookie(token, sessionExpiresAt(now)));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
