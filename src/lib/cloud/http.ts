import { NextResponse } from "next/server";
import { AuthError } from "@/lib/cloud/service";

/** Reads a JSON body. A bad body becomes an empty object, so validation reports the missing fields. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/** Turns service errors into JSON with the message to show. Unknown errors never leak their text. */
export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("auth request failed:", error instanceof Error ? error.name : "unknown");
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

export function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
