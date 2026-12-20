import { NextResponse } from "next/server";
import { roleSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

/** Creates a custom role. Needs the manage-roles permission. */
export async function POST(request: Request) {
  const parsed = roleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    return NextResponse.json(await withTracker((t) => t.createRole(parsed.data)), { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
