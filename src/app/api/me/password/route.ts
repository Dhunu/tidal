import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { requestMeta, saveEventSafely } from "@/lib/cloud/events";
import { cloudRepo } from "@/lib/cloud/repo";
import { currentSessionToken, currentUser } from "@/lib/cloud/session";
import { AuthError, changePassword } from "@/lib/cloud/service";

export async function POST(request: Request) {
  try {
    const me = await currentUser();
    const token = await currentSessionToken();
    if (!me || !token) throw new AuthError("Log in first.", 401);
    await changePassword(await cloudRepo(), me, token, await readJson(request));
    await saveEventSafely({ userId: me.userId, orgId: me.orgId, kind: "password_changed", ...requestMeta(request) });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
