import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/cloud/http";
import { withAdmin } from "@/lib/cloud/admin-request";
import { listUsers } from "@/lib/cloud/admin";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const page = Number(url.searchParams.get("page") ?? "0");
  try {
    return NextResponse.json(await withAdmin((db) => listUsers(db, {
      q: url.searchParams.get("q") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      page: Number.isFinite(page) ? page : 0,
    })));
  } catch (error) {
    return errorResponse(error);
  }
}
