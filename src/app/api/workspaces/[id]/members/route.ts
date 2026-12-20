import { NextResponse } from "next/server";
import { memberSchema } from "@/lib/model";
import {
  badRequest,
  trackerErrorResponse,
  withTracker,
} from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = memberSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    if (
      !(await withTracker((t) => t.addWorkspaceMember(id, parsed.data.userId)))
    ) {
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 },
      );
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
