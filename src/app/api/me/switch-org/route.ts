import { NextResponse } from "next/server";
import { sessionExpiresAt } from "@/lib/cloud/auth";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { cloudRepo } from "@/lib/cloud/repo";
import { currentSessionToken, currentUser, sessionCookie } from "@/lib/cloud/session";
import { AuthError, switchOrganisation } from "@/lib/cloud/service";

/** Signs the person in to another organisation they belong to. */
export async function POST(request: Request) {
  try {
    const me = await currentUser();
    const token = await currentSessionToken();
    if (!me || !token) throw new AuthError("Log in first.", 401);
    const now = new Date();
    const next = await switchOrganisation(await cloudRepo(), me.userId, token, await readJson(request), now);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(sessionCookie(next.token, sessionExpiresAt(now)));
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
