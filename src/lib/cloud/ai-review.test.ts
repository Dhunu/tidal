import { MongoClient, type Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The env is read once per process, so the tests switch these values directly.
const cfg = vi.hoisted(() => ({
  ANTHROPIC_API_KEY: "test-key" as string | undefined,
  TIDAL_AI_REVIEW: "on" as "on" | "off",
  SESSION_SECRET: undefined as string | undefined,
}));
vi.mock("@/lib/env", () => ({ env: () => cfg }));

import { classifyComment, reviewSavedComment } from "@/lib/cloud/ai-review";

type Doc = { _id: string; [field: string]: unknown };
let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = new MongoClient(server.getUri());
  await client.connect();
  db = client.db("tidal_ai_test");
}, 180_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  cfg.ANTHROPIC_API_KEY = "test-key";
  cfg.TIDAL_AI_REVIEW = "on";
  for (const name of ["comments", "reports"]) await db.collection<Doc>(name).deleteMany({});
});

/** A fake model reply in the shape the Messages API returns. */
const reply = (text: string, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status }));

describe("classifyComment", () => {
  it("returns the reason the model gives, and sends the comment as data", async () => {
    const fake = reply('{"reason": "spam"}');
    expect(await classifyComment("buy cheap pills", fake)).toBe("spam");
    const [, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
    const sent = JSON.parse(String(init.body)) as { messages: { content: string }[] };
    expect(sent.messages[0].content).toBe("<comment>\nbuy cheap pills\n</comment>");
  });

  it("gives null for a clean comment", async () => {
    expect(await classifyComment("looks good to me", reply('{"reason": null}'))).toBeNull();
  });

  it("gives null for a reply it cannot read, a reason it does not know, or a failed call", async () => {
    expect(await classifyComment("x", reply("not json"))).toBeNull();
    expect(await classifyComment("x", reply('{"reason": "made-up"}'))).toBeNull();
    expect(await classifyComment("x", reply('{"reason": "spam"}', 500))).toBeNull();
    expect(await classifyComment("x", vi.fn(async () => { throw new Error("offline"); }))).toBeNull();
  });

  it("does not call the model at all without a key", async () => {
    cfg.ANTHROPIC_API_KEY = undefined;
    const fake = reply('{"reason": "spam"}');
    expect(await classifyComment("x", fake)).toBeNull();
    expect(fake).not.toHaveBeenCalled();
  });
});

describe("reviewSavedComment", () => {
  const comment = { _id: "c1", orgId: "o1", taskId: "t1", body: "buy cheap pills now", authorId: "ada", deletedAt: null };

  it("opens an AI report that names no reporter when the model flags the comment", async () => {
    await db.collection<Doc>("comments").insertOne(comment);
    const id = await reviewSavedComment(db, "c1", reply('{"reason": "spam"}'));
    expect(id).not.toBeNull();
    const row = await db.collection<Doc>("reports").findOne({ _id: id! });
    expect(row).toMatchObject({ source: "ai", reason: "spam", reporterId: null, authorId: "ada", status: "open", body: "buy cheap pills now" });
  });

  it("does nothing when AI review is off, and never sends the comment", async () => {
    cfg.TIDAL_AI_REVIEW = "off";
    await db.collection<Doc>("comments").insertOne(comment);
    const fake = reply('{"reason": "spam"}');
    expect(await reviewSavedComment(db, "c1", fake)).toBeNull();
    expect(fake).not.toHaveBeenCalled();
    expect(await db.collection("reports").countDocuments({})).toBe(0);
  });

  it("opens nothing for a clean comment", async () => {
    await db.collection<Doc>("comments").insertOne(comment);
    expect(await reviewSavedComment(db, "c1", reply('{"reason": null}'))).toBeNull();
  });
});
