import { after, NextResponse } from "next/server";
import { commentSchema } from "@/lib/model";
import { getDb } from "@/lib/cloud/mongo";
import { reviewSavedComment } from "@/lib/cloud/ai-review";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return NextResponse.json(await withTracker((t) => t.listComments(id)));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = commentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const comment = await withTracker((t) => t.addComment(id, parsed.data.body));
    if (!comment) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    // Runs after the response is sent. Off unless AI review is switched on; it never blocks the comment.
    after(async () => {
      await reviewSavedComment(await getDb(), comment.id).catch(() => undefined);
    });
    return NextResponse.json(comment, { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
