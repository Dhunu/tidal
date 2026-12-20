import { type Db, MongoClient } from "mongodb";
import { env } from "@/lib/env";
import { COLLECTIONS, INDEXES } from "@/lib/cloud/schema";

export const DB_NAME = "tidal";

const g = globalThis as unknown as { __tidalMongo?: Promise<MongoClient>; __tidalIndexes?: Promise<void> };

/** One client per server process, shared by every request. */
export function mongoClient(): Promise<MongoClient> {
  const uri = env().MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  g.__tidalMongo ??= new MongoClient(uri).connect();
  return g.__tidalMongo;
}

export async function getDb(): Promise<Db> {
  return (await mongoClient()).db(DB_NAME);
}

export async function closeMongo(): Promise<void> {
  const pending = g.__tidalMongo;
  g.__tidalMongo = undefined;
  g.__tidalIndexes = undefined;
  if (pending) await (await pending).close();
}

/** Creates every index from schema.ts. createIndexes is idempotent, so running it on each start is safe. */
export function ensureIndexes(db: Db): Promise<void> {
  g.__tidalIndexes ??= Promise.all(
    COLLECTIONS.map((name) =>
      db.collection(name).createIndexes(INDEXES[name].map(({ key, name: indexName, unique, partialFilterExpression, expireAfterSeconds }) => ({
        key,
        name: indexName,
        ...(unique ? { unique } : {}),
        ...(partialFilterExpression ? { partialFilterExpression } : {}),
        ...(expireAfterSeconds !== undefined ? { expireAfterSeconds } : {}),
      }))),
    ),
  ).then(() => undefined);
  return g.__tidalIndexes;
}
