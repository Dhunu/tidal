import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { listReports, type ReportStatus } from "@/lib/cloud/reports";
import { AuthError } from "@/lib/cloud/service";

const STATUSES = ["open", "dismissed", "actioned"] as const satisfies readonly ReportStatus[];

/** The report queue. Shows comment text, so only the platform admin can read it. */
export async function GET(request: Request) {
  const status = new URL(request.url).searchParams.get("status") ?? "open";
  const parsed = z.enum(STATUSES).safeParse(status);
  if (!parsed.success) return errorResponse(new AuthError("Unknown report status.", 400));
  try {
    return NextResponse.json(await withAdmin((db) => listReports(db, parsed.data)));
  } catch (error) {
    return errorResponse(error);
  }
}
