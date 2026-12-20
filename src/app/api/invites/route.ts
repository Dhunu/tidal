import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { cloudRepo } from "@/lib/cloud/repo";
import { currentUser } from "@/lib/cloud/session";
import { AuthError, createInvite } from "@/lib/cloud/service";

/** Admin only. Returns the invite link once; email delivery comes later. */
export async function POST(request: Request) {
  try {
    const actor = await currentUser();
    if (!actor) throw new AuthError("Log in first.", 401);
    const { token, expiresAt } = await createInvite(await cloudRepo(), actor, await readJson(request), new Date());
    const origin = new URL(request.url).origin;
    return NextResponse.json({ url: `${origin}/invite/${token}`, expiresAt: expiresAt.toISOString() }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
