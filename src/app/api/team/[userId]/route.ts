import { NextResponse } from "next/server";
import { teamUpdateSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ userId: string }> };

/** Needs the manage-team permission: change role and/or workspace access. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { userId } = await params;
  const parsed = teamUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    if (!(await withTracker((t) => t.setMember(userId, parsed.data)))) {
      return NextResponse.json({ error: "Person not found" }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

/** Needs the manage-team permission: remove someone from the organisation. */
export async function DELETE(_request: Request, { params }: Ctx) {
  const { userId } = await params;
  try {
    if (!(await withTracker((t) => t.removeMember(userId)))) {
      return NextResponse.json({ error: "Person not found" }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
