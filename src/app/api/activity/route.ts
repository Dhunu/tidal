import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

/** GET /api/activity?task=<id> returns that task's entries; without it, everything you can see, newest first. */
export async function GET(request: Request) {
  try {
    const task = new URL(request.url).searchParams.get("task") ?? undefined;
    return NextResponse.json(await withTracker((t) => t.listActivity(task)));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
