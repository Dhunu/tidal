/** Runs once when the server starts: builds the Atlas indexes if a Mongo URI is set. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.MONGODB_URI) return;
  const { getDb, ensureIndexes } = await import("@/lib/cloud/mongo");
  await ensureIndexes(await getDb());
}
