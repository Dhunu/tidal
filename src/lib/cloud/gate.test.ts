import { describe, expect, it } from "vitest";
import { gateFor, isPublicPath } from "@/lib/cloud/gate";

describe("login gate", () => {
  it("lets signed-out people reach the sign-in pages and their own invite link", () => {
    for (const path of ["/login", "/signup", "/invite/abc123", "/api/auth/login", "/api/auth/signup", "/api/invites/accept"]) {
      expect(isPublicPath(path)).toBe(true);
      expect(gateFor(path, false)).toBe("allow");
    }
  });

  it("sends a signed-out visitor from the board to the login page", () => {
    expect(gateFor("/", false)).toBe("redirect-login");
    expect(gateFor("/team", false)).toBe("redirect-login");
  });

  it("answers 401 to the tracker API when signed out", () => {
    expect(gateFor("/api/tasks", false)).toBe("api-401");
    expect(gateFor("/api/state", false)).toBe("api-401");
    expect(gateFor("/api/invites", false)).toBe("api-401");
  });

  it("lets a signed-in person through everywhere", () => {
    expect(gateFor("/", true)).toBe("allow");
    expect(gateFor("/api/tasks", true)).toBe("allow");
  });

  it("lets signed-out browsers fetch the install files and the offline page", () => {
    for (const path of ["/manifest.webmanifest", "/sw.js", "/offline", "/icons/icon-192.png"]) {
      expect(isPublicPath(path)).toBe(true);
    }
    expect(isPublicPath("/sw.js.map")).toBe(false);
  });

  it("does not treat a lookalike path as public", () => {
    expect(isPublicPath("/login-admin")).toBe(false);
    expect(isPublicPath("/api/auth-tokens")).toBe(false);
  });
});
