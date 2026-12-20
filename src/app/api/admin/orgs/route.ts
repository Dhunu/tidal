import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { listOrgs } from "@/lib/cloud/admin";

export async function GET() {
  try {
    return NextResponse.json({ items: await withAdmin((db) => listOrgs(db)) });
  } catch (error) {
    return errorResponse(error);
  }
}
