import { z } from "zod";

/** Every variable the app reads. The names also live in .env.example; values never leave this file. */
const schema = z.object({
  MONGODB_URI: z.string().startsWith("mongodb").optional(),
  APP_URL: z.url().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32).optional(),
  ABLY_API_KEY: z.string().min(1).optional(),
  EMAIL_API_KEY: z.string().min(1).optional(),
  /** Needed only when AI comment review is on. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** AI comment review is off unless this is "on". It sends comment text to the model provider. */
  TIDAL_AI_REVIEW: z.enum(["on", "off"]).default("off"),
});

export type Env = z.infer<typeof schema>;

/** Throws naming the bad variables only, so a wrong value is never echoed into logs. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`Invalid environment variables: ${names.join(", ")}`);
  }
  return result.data;
}

let cached: Env | null = null;

export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
