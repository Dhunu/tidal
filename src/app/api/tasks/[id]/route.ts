import { NextResponse } from "next/server";
import { taskPatchSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = taskPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  if (parsed.data.parentId === id) return badRequest("A task cannot be its own subtask");
  try {
    const task = await withTracker((t) => t.updateTask(id, parsed.data));
    if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    return NextResponse.json(task);
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    if (!(await withTracker((t) => t.deleteTask(id)))) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
