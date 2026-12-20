import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { userDetail } from "@/lib/cloud/admin";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return NextResponse.json(await withAdmin((db) => userDetail(db, id)));
  } catch (error) {
    return errorResponse(error);
  }
}
