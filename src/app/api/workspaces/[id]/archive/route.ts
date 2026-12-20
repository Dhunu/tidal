import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

/** What archiving would hide: the workspace's projects with their open tickets. */
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    const summary = await withTracker((t) => t.workspaceArchiveSummary(id));
    if (!summary)
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 },
      );
    return NextResponse.json(summary);
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function POST(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (!(await withTracker((t) => t.setWorkspaceArchived(id, true))))
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 },
      );
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
