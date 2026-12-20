import { NextResponse } from "next/server";
import { taskCreateSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

export async function POST(request: Request) {
  const parsed = taskCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    return NextResponse.json(await withTracker((t) => t.createTask(parsed.data)), { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
