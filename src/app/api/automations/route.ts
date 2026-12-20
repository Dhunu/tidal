import { NextResponse } from "next/server";
import { automationSchema } from "@/lib/model";
import { badRequest, trackerErrorResponse, withTracker } from "@/lib/cloud/tracker-request";

export async function GET() {
  try {
    return NextResponse.json(await withTracker((t) => t.listAutomations()));
  } catch (error) {
    return trackerErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const parsed = automationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues[0].message);
  try {
    return NextResponse.json(await withTracker((t) => t.createAutomation(parsed.data.status, parsed.data.url)), { status: 201 });
  } catch (error) {
    return trackerErrorResponse(error);
  }
}
