import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { auditLog } from "@/lib/cloud/admin";

export async function GET() {
  try {
    return NextResponse.json({ items: await withAdmin((db) => auditLog(db, 200)) });
  } catch (error) {
    return errorResponse(error);
  }
}
