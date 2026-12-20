import { NextResponse } from "next/server";
import { customPeriodSchema } from "@/lib/model";
import {
  badRequest,
  trackerErrorResponse,
  withTracker,
} from "@/lib/cloud/tracker-request";

type Ctx = { params: Promise<{ id: string }> };

/** Adds a custom period (a fixed date range) to a workspace. */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = customPeriodSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    const period = await withTracker((t) => t.createPeriod(id, parsed.data));
    if (!period)
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 },
      );
    return NextResponse.json(period, { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
