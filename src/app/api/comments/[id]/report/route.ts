import { NextResponse } from "next/server";
import { commentReportSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

/** Any member who can see the ticket can report one of its comments. The platform admin reviews it. */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = commentReportSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const report = await withTracker((t) => t.reportComment(id, parsed.data.reason, parsed.data.note));
    if (!report) return NextResponse.json({ error: "Comment not found" }, { status: 404 });
    return NextResponse.json(report, { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
