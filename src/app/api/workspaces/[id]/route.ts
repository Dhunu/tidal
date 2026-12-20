import { NextResponse } from "next/server";
import { workspaceUpdateSchema } from "@/lib/model";
import {
  badRequest,
  trackerErrorResponse,
  withTracker,
} from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

/** Renames the workspace and/or changes how it is cut into periods. Each part is optional. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = workspaceUpdateSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const workspace = await withTracker(async (t) => {
      let current = null;
      if (parsed.data.name !== undefined)
        current = await t.renameWorkspace(id, parsed.data.name);
      if (parsed.data.periodRule !== undefined)
        current = await t.setPeriodRule(id, parsed.data.periodRule);
      return current;
    });
    if (!workspace)
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 },
      );
    return NextResponse.json(workspace);
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
