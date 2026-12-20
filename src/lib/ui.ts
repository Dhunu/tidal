import type { Color, Priority, Status, Task } from "@/lib/model";

export const STATUS_META: Record<Status, { label: string }> = {
  todo: { label: "Todo" },
  doing: { label: "In progress" },
  review: { label: "Design review" },
  devdone: { label: "Dev done" },
  qa: { label: "In QA" },
  hold: { label: "On hold" },
  done: { label: "Done" },
};

export const PRIORITY_META: Record<Priority, { label: string; rank: number }> = {
  urgent: { label: "Urgent", rank: 3 },
  high: { label: "High", rank: 2 },
  medium: { label: "Medium", rank: 1 },
  low: { label: "Low", rank: 0 },
};

export const COLOR_META: Record<Color, { dot: string }> = {
  violet: { dot: "bg-[#8b8ef5]" },
  fuchsia: { dot: "bg-[#d46bf0]" },
  sky: { dot: "bg-[#5cb8f5]" },
  amber: { dot: "bg-[#f2b24c]" },
  emerald: { dot: "bg-[#4cc38a]" },
  rose: { dot: "bg-[#f07590]" },
  cyan: { dot: "bg-[#4fd1e0]" },
  orange: { dot: "bg-[#f58c4c]" },
  lime: { dot: "bg-[#a6d64f]" },
};

/** Local calendar day as YYYY-MM-DD (matches the due_date format). */
export const todayStr = () => new Date().toLocaleDateString("en-CA");

export const isOverdue = (t: Task) => !!t.dueDate && t.status !== "done" && t.dueDate < todayStr();

/** Today view: in progress, or due today or earlier, and not done. */
export const isToday = (t: Task) =>
  t.status !== "done" && (t.status === "doing" || (!!t.dueDate && t.dueDate <= todayStr()));

export const formatDue = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Small fetch wrapper: JSON in/out, throws with the server's error message. */
export async function api<T = void>(url: string, opts?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: opts?.method ?? "GET",
    headers: opts?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
