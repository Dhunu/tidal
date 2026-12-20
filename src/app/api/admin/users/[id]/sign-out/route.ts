import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { signOutEverywhere } from "@/lib/cloud/admin";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  const { id } = await params;
  try {
    return NextResponse.json(await withAdmin((db, actor) => signOutEverywhere(db, actor, id)));
  } catch (error) {
    return errorResponse(error);
  }
}
