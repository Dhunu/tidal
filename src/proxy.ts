import { NextResponse, type NextRequest } from "next/server";
import { gateFor, isPublicPath, SESSION_COOKIE } from "@/lib/cloud/gate";
import { cloudRepo } from "@/lib/cloud/repo";
import { resolveSession } from "@/lib/cloud/service";

/** Every request except static files passes here. Signed-out visitors are sent to /login (pages) or get 401 (API). */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value ?? null;
  const user = await resolveSession(await cloudRepo(), token, new Date());
  const result = gateFor(pathname, user !== null);
  if (result === "allow") return NextResponse.next();
  if (result === "api-401") return NextResponse.json({ error: "Log in first." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
