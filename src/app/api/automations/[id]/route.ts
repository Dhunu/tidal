import { NextResponse } from "next/server";
import { trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (!(await withTracker((t) => t.deleteAutomation(id)))) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
