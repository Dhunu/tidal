import { NextResponse } from "next/server";
import { projectPatchSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = projectPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const project = await withTracker((t) => t.updateProject(id, parsed.data));
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    return NextResponse.json(project);
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (!(await withTracker((t) => t.deleteProject(id)))) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
