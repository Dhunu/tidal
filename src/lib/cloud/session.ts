import { cookies } from "next/headers";
import { cloudRepo } from "@/lib/cloud/repo";
import { type CurrentUser, resolveSession } from "@/lib/cloud/service";

import { SESSION_COOKIE } from "@/lib/cloud/gate";

export { SESSION_COOKIE };

/** The signed-in person for this request, read from the HttpOnly cookie. Null when signed out. */
export async function currentUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  return resolveSession(await cloudRepo(), jar.get(SESSION_COOKIE)?.value ?? null, new Date());
}

/** The raw token of this request's session cookie (used to keep the current session when other ones end). */
export async function currentSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export function sessionCookie(token: string | null, expires: Date | null) {
  return {
    name: SESSION_COOKIE,
    value: token ?? "",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expires ?? new Date(0),
  };
}
