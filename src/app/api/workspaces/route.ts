import { NextResponse } from "next/server";
import { workspaceCreateSchema } from "@/lib/model";
import {
  badRequest,
  trackerErrorResponse,
  withTracker,
} from "@/lib/cloud/tracker-request";

export async function POST(request: Request) {
  const parsed = workspaceCreateSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    return NextResponse.json(
      await withTracker((t) =>
        t.createWorkspace(parsed.data.name, parsed.data.periodRule),
      ),
      { status: 201 },
    );
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
