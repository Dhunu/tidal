import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

/** Everyone sees people and roles. Emails, invites and the workspace list are for admins. */
export async function GET() {
  try {
    return NextResponse.json(await withTracker((t) => t.team()));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
