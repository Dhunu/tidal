import Ably from "ably";
import { createHttpClient } from "@ably/pubsub-server";
import { env } from "@/lib/env";

/** One channel per organisation. Browsers may subscribe; only the server publishes. */
export const channelFor = (orgId: string) => `org:${orgId}`;

// shortcut: `ably` only signs token requests here (no network); publishing uses @ably/pubsub-server, which the account requires
let signer: Ably.Rest | null = null;
let publisher: ReturnType<typeof createHttpClient> | null = null;

/** Ably token request for one signed-in person: subscribe-only, on their organisation's channel. Null when realtime is off. */
export async function tokenRequestFor(userId: string, orgId: string) {
  const key = env().ABLY_API_KEY;
  if (!key) return null;
  signer ??= new Ably.Rest({ key });
  return signer.auth.createTokenRequest({
    clientId: userId,
    capability: JSON.stringify({ [channelFor(orgId)]: ["subscribe"] }),
    ttl: 60 * 60 * 1000,
  });
}

/** Tells the organisation's open boards to reload. No-op when realtime is off. A failed publish never fails the write. */
export async function publishChange(orgId: string): Promise<void> {
  const key = env().ABLY_API_KEY;
  if (!key) return;
  publisher ??= createHttpClient({ key });
  try {
    await publisher.channels.get(channelFor(orgId)).publish("changed", {});
  } catch (error) {
    console.error("realtime publish failed:", error instanceof Error ? error.name : "unknown");
  }
}
