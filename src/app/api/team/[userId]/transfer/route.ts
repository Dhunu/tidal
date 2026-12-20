import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ userId: string }> };

/** Only the current admin can call this: the admin role moves to the person and the caller becomes a member. */
export async function POST(_request: Request, { params }: Ctx) {
  const { userId } = await params;
  try {
    if (!(await withTracker((t) => t.transferAdmin(userId)))) {
      return NextResponse.json({ error: "Person not found" }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
