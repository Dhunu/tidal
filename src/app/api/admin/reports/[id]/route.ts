import { NextResponse } from "next/server";
import { reportActionSchema } from "@/lib/model";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { resolveReport } from "@/lib/cloud/reports";
import { AuthError } from "@/lib/cloud/service";

type Ctx = { params: Promise<{ id: string }> };

/** Dismiss the report, or suspend or ban the comment's author. */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = reportActionSchema.safeParse(await readJson(request));
  if (!parsed.success) return errorResponse(new AuthError("Pick dismiss, suspend or ban.", 400));
  try {
    await withAdmin((db, actor) => resolveReport(db, actor, id, parsed.data.action));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
