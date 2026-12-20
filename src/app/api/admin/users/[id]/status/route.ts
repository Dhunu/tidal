import { NextResponse } from "next/server";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { z } from "zod";
import { ACCOUNT_STATUSES, setAccountStatus } from "@/lib/cloud/admin";
import { AuthError } from "@/lib/cloud/service";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  status: z.enum(ACCOUNT_STATUSES),
  reason: z.string().trim().max(300).optional().default(""),
});

/** Suspend (block), ban, or restore an account. Needs a reason to block or ban. */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) return errorResponse(new AuthError(parsed.error.issues[0]?.message ?? "Check the form.", 400));
  try {
    return NextResponse.json(await withAdmin((db, actor) => setAccountStatus(db, actor, id, parsed.data.status, parsed.data.reason)));
  } catch (error) {
    return errorResponse(error);
  }
}
