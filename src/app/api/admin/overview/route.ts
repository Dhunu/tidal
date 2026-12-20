import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { overview } from "@/lib/cloud/admin";

export async function GET() {
  try {
    return NextResponse.json(await withAdmin((db) => overview(db)));
  } catch (error) {
    return errorResponse(error);
  }
}
