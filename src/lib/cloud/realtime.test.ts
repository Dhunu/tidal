import { describe, expect, it } from "vitest";
import { channelFor, publishChange, tokenRequestFor } from "./realtime";

// Runs without ABLY_API_KEY, so realtime is off: nothing is sent and no token is issued.
describe("realtime when off", () => {
  it("names one channel per organisation", () => {
    expect(channelFor("org-1")).toBe("org:org-1");
  });

  it("issues no token and publishes nothing", async () => {
    expect(await tokenRequestFor("user-1", "org-1")).toBeNull();
    await expect(publishChange("org-1")).resolves.toBeUndefined();
  });
});
