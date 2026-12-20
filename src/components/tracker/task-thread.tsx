"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  REPORT_REASON_LABEL,
  REPORT_REASONS,
  type ActivityEntry,
  type Comment,
  type ReportReason,
} from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";
import { VerifyButton } from "./activity";
import { LinkBody } from "./link-body";

type TimelineItem =
  | { key: string; at: string; comment: Comment }
  | { key: string; at: string; entry: ActivityEntry };

/**
 * Comments and this ticket's activity as one timeline, oldest first, with the composer pinned below.
 * The parent sizes it (a fixed-height column in the page sidebar or the dialog).
 */
export function TaskThread({ taskId }: { taskId: string }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<Comment[]>(`/api/tasks/${taskId}/comments`),
      api<ActivityEntry[]>(`/api/activity?task=${encodeURIComponent(taskId)}`),
    ])
      .then(([c, a]) => {
        if (!live) return;
        setComments(c);
        setEntries(a);
        setLoaded(true);
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [taskId]);

  const items: TimelineItem[] = [
    ...comments.map((c) => ({ key: `c-${c.id}`, at: c.createdAt, comment: c })),
    ...entries.map((e) => ({ key: `a-${e.id}`, at: e.at, entry: e })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  // Newest activity sits at the bottom, next to the composer.
  const count = items.length;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  async function post() {
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const c = await api<Comment>(`/api/tasks/${taskId}/comments`, {
        method: "POST",
        body: { body: body.trim() },
      });
      setComments((list) => [...list, c]);
      setBody("");
      // Reload activity too, so the new comment's entry shows up in order.
      setEntries(
        await api<ActivityEntry[]>(
          `/api/activity?task=${encodeURIComponent(taskId)}`,
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Comments and activity"
      className="flex h-full min-h-0 flex-col"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-medium text-foreground">Comments</h3>
          <span className="text-xs tabular-nums text-faint">
            {comments.length}
          </span>
        </div>
        <VerifyButton />
      </header>

      <ol
        ref={listRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        {!loaded && !error && <li className="text-xs text-faint">Loading…</li>}
        {loaded && items.length === 0 && (
          <li className="text-xs text-faint">No comments or activity yet.</li>
        )}
        {items.map((item) =>
          "comment" in item ? (
            <li
              key={item.key}
              className="rounded-md border border-border bg-surface-2 p-2.5"
            >
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <span className="text-[12px] font-medium text-foreground">
                  {item.comment.authorName ?? "Earlier comment"}
                </span>
                <time
                  className="shrink-0 text-[11px] text-faint tabular-nums"
                  dateTime={item.comment.createdAt}
                >
                  {formatTime(item.comment.createdAt)}
                </time>
              </div>
              <LinkBody text={item.comment.body} />
              {item.comment.authorId && (
                <ReportComment commentId={item.comment.id} />
              )}
            </li>
          ) : (
            <li
              key={item.key}
              className="flex gap-2 px-1 text-[12px] text-muted-foreground"
            >
              <span
                className="mt-1.5 size-1.5 shrink-0 rounded-full bg-faint"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="text-foreground">
                  {item.entry.actorName ?? "Someone"}
                </span>{" "}
                {item.entry.detail}
                {item.entry.taskId !== taskId && (
                  <span className="ml-1.5 rounded border border-border px-1 text-[10px] text-faint">
                    {item.entry.taskTitle ?? "Deleted subtask"}
                  </span>
                )}
              </span>
              <time
                className="shrink-0 text-[11px] text-faint tabular-nums"
                dateTime={item.entry.at}
              >
                {formatTime(item.entry.at)}
              </time>
            </li>
          ),
        )}
      </ol>

      <div className="space-y-2 border-t border-border p-3">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void post();
          }}
          rows={2}
          maxLength={2000}
          aria-label="Write a comment"
          placeholder="Write a comment… ⌘↵ to post"
          className="w-full resize-none rounded-md border border-border-strong bg-surface-2 p-2 text-[13px] text-foreground outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <div className="flex items-center justify-between gap-2">
          {error ? (
            <span
              role="alert"
              className="min-w-0 truncate text-xs text-[#f07590]"
            >
              {error}
            </span>
          ) : (
            <span />
          )}
          <Button
            type="button"
            size="sm"
            onClick={post}
            disabled={!body.trim() || busy}
          >
            Post comment
          </Button>
        </div>
      </div>
    </section>
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** A link under a comment that opens a small form: reason and an optional note. The platform admin reviews it. */
function ReportComment({ commentId }: { commentId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    try {
      await api(`/api/comments/${commentId}/report`, {
        method: "POST",
        body: { reason, note },
      });
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  if (sent)
    return (
      <p role="status" className="mt-1.5 text-[11px] text-faint">
        Reported. The platform admin will review it.
      </p>
    );
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1.5 text-[11px] text-faint underline-offset-2 hover:text-foreground hover:underline"
      >
        Report
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <select
        aria-label="Reason for report"
        value={reason}
        onChange={(e) => setReason(e.target.value as ReportReason)}
        className="h-8 rounded-md border border-border-strong bg-surface-2 px-2 text-[12px] text-foreground"
      >
        {REPORT_REASONS.map((r) => (
          <option key={r} value={r}>
            {REPORT_REASON_LABEL[r]}
          </option>
        ))}
      </select>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={500}
        aria-label="Note for the admin (optional)"
        placeholder="Optional note for the admin"
        className="w-full resize-none rounded-md border border-border-strong bg-surface-2 p-2 text-[12px] text-foreground outline-none placeholder:text-faint"
      />
      <div className="flex items-center justify-end gap-2">
        {error && (
          <span role="alert" className="mr-auto text-xs text-[#f07590]">
            {error}
          </span>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
          disabled={sending}
        >
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={send} disabled={sending}>
          Send report
        </Button>
      </div>
    </div>
  );
}
