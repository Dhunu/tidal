/** Cookie that carries the session token. Shared by the proxy, the routes and the pages. */
export const SESSION_COOKIE = "tidal_session";

const PUBLIC_PREFIXES = ["/login", "/signup", "/invite/", "/api/auth/", "/icons/"];
// Install and offline files: the manifest, service worker, icons and offline page hold no account data.
const PUBLIC_PATHS = ["/api/invites/accept", "/manifest.webmanifest", "/sw.js", "/offline"];

/** Pages and endpoints a signed-out person may reach. Everything else needs a session. */
export function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => (prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`)));
}

export type GateResult = "allow" | "redirect-login" | "api-401";

export function gateFor(pathname: string, signedIn: boolean): GateResult {
  if (isPublicPath(pathname) || signedIn) return "allow";
  return pathname.startsWith("/api/") ? "api-401" : "redirect-login";
}
