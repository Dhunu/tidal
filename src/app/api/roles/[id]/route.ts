import { NextResponse } from "next/server";
import { roleUpdateSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

/** Renames a custom role or changes its permissions. Needs the manage-roles permission. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = roleUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    return NextResponse.json(await withTracker((t) => t.updateRole(id, parsed.data)));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

/** Deletes a custom role that nobody has. Needs the manage-roles permission. */
export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (!(await withTracker((t) => t.deleteRole(id)))) {
      return NextResponse.json({ error: "Role not found" }, { status: 404 });
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
