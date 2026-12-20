import { NextResponse } from "next/server";
import { orgBanSchema } from "@/lib/model";
import { errorResponse, readJson } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { banFromOrg, unbanFromOrg } from "@/lib/cloud/admin";
import { AuthError } from "@/lib/cloud/service";

type Ctx = { params: Promise<{ id: string }> };

/** Removes the person from one organisation and blocks them from rejoining it. Their account stays. */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = orgBanSchema.safeParse(await readJson(request));
  if (!parsed.success) return errorResponse(new AuthError(parsed.error.issues[0]?.message ?? "Check the form.", 400));
  try {
    await withAdmin((db, actor) => banFromOrg(db, actor, id, parsed.data.orgId, parsed.data.reason));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Lifts an organisation ban. The orgId comes from the query string. */
export async function DELETE(request: Request, { params }: Ctx) {
  const { id } = await params;
  const orgId = new URL(request.url).searchParams.get("orgId") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return errorResponse(new AuthError("Pick an organisation.", 400));
  try {
    await withAdmin((db, actor) => unbanFromOrg(db, actor, id, orgId));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
