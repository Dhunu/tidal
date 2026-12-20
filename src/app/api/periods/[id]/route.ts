import { NextResponse } from "next/server";
import { customPeriodSchema } from "@/lib/model";
import {
  badRequest,
  trackerErrorResponse,
  withTracker,
} from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = customPeriodSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const period = await withTracker((t) => t.updatePeriod(id, parsed.data));
    if (!period)
      return NextResponse.json({ error: "Period not found" }, { status: 404 });
    return NextResponse.json(period);
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    const ok = await withTracker((t) => t.deletePeriod(id));
    if (!ok)
      return NextResponse.json({ error: "Period not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
