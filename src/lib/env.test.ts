import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";

describe("parseEnv", () => {
  it("runs without cloud variables so the SQLite app still starts", () => {
    const parsed = parseEnv({});
    expect(parsed.MONGODB_URI).toBeUndefined();
    expect(parsed.APP_URL).toBe("http://localhost:3000");
  });

  it("rejects a Mongo URI that is not a mongodb URI", () => {
    expect(() => parseEnv({ MONGODB_URI: "https://example.com" })).toThrow(/MONGODB_URI/);
  });

  it("names the bad variable but never its value", () => {
    try {
      parseEnv({ APP_URL: "not a url secret-value-123" });
      throw new Error("should have failed");
    } catch (e) {
      expect((e as Error).message).toMatch(/APP_URL/);
      expect((e as Error).message).not.toMatch(/secret-value-123/);
    }
  });

  it("requires a session secret of at least 32 characters when given", () => {
    expect(() => parseEnv({ SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
    expect(parseEnv({ SESSION_SECRET: "x".repeat(32) }).SESSION_SECRET).toHaveLength(32);
  });
});
