import { NextResponse } from "next/server";
import { channelFor, tokenRequestFor } from "@/lib/cloud/realtime";
import { currentUser } from "@/lib/cloud/session";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

/** The organisation's channel and a token that may only subscribe to it. */
export async function GET() {
  try {
    const me = await currentUser();
    if (!me) return NextResponse.json({ error: "Log in first." }, { status: 401 });
    await withTracker(async () => undefined); // throws unless the person is still a member
    const tokenRequest = await tokenRequestFor(me.userId, me.orgId);
    if (!tokenRequest) return NextResponse.json({ error: "Live updates are off." }, { status: 503 });
    return NextResponse.json({ channel: channelFor(me.orgId), tokenRequest });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
