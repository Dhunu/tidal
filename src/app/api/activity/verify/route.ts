import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

export async function GET() {
  try {
    return NextResponse.json(await withTracker((t) => t.verifyActivity()));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
