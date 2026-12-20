"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ReportRow, ReportStatus } from "@/lib/cloud/reports";
import { REPORT_REASON_LABEL } from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";

const FILTERS: { id: ReportStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "actioned", label: "Actioned" },
  { id: "dismissed", label: "Dismissed" },
];
type Action = "dismiss" | "suspend" | "ban";

/** The report queue. Comment text is shown only here, to the platform admin. */
export function ReportsView({ onError }: { onError: (m: string | null) => void }) {
  const [status, setStatus] = useState<ReportStatus>("open");
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  // Suspend and ban need a second click: the first arms the button, the second does it.
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<ReportRow[]>(`/api/admin/reports?status=${status}`)
      .then((r) => { if (live) setRows(r); })
      .catch((e: unknown) => { if (live) onError(errorMessage(e)); });
    return () => { live = false; };
  }, [status, version, onError]);

  async function act(report: ReportRow, action: Action) {
    const key = `${report.id}:${action}`;
    if (action !== "dismiss" && armed !== key) return setArmed(key);
    setBusy(report.id);
    setArmed(null);
    onError(null);
    try {
      await api(`/api/admin/reports/${report.id}`, { method: "POST", body: { action } });
      setVersion((v) => v + 1);
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Report status" className="flex gap-1 border-b border-border">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={status === f.id}
            onClick={() => { setRows(null); setStatus(f.id); }}
            className={`-mb-px border-b-2 px-3 py-2 text-[13px] ${status === f.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows === null && <p className="text-sm text-faint">Loading…</p>}
      {rows?.length === 0 && <p className="text-sm text-faint">No {status} reports.</p>}

      <ul className="flex flex-col gap-3">
        {rows?.map((r) => (
          <li key={r.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-rose-300 ring-1 ring-inset ring-rose-500/25">{REPORT_REASON_LABEL[r.reason]}</span>
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-muted-foreground">{r.source === "ai" ? "AI review" : "Member report"}</span>
              <span className="text-faint">{r.orgName}</span>
              <span className="ml-auto text-faint tabular-nums">{new Date(r.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            <blockquote className="mt-3 rounded-md border border-border bg-white/[0.02] p-3 text-[13px] whitespace-pre-wrap">{r.commentBody}</blockquote>
            <p className="mt-2 text-[12px] text-muted-foreground">
              Author: <span className="text-foreground">{r.authorName}</span>
              {r.reporterName ? <> · Reported by {r.reporterName}</> : <> · Found by AI review</>}
            </p>
            {r.note && <p className="mt-1 text-[12px] text-muted-foreground">Note: {r.note}</p>}
            {r.resolution && <p className="mt-1 text-[12px] text-emerald-300">{r.resolution}</p>}

            {status === "open" && (
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => act(r, "dismiss")}>Dismiss</Button>
                <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => act(r, "suspend")}>
                  {armed === `${r.id}:suspend` ? "Confirm suspend" : "Suspend author"}
                </Button>
                <Button size="sm" variant="destructive" disabled={busy === r.id} onClick={() => act(r, "ban")}>
                  {armed === `${r.id}:ban` ? "Confirm ban" : "Ban author"}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
