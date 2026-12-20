"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STATUSES, type Automation, type Status } from "@/lib/model";
import { STATUS_META, api, errorMessage } from "@/lib/ui";
import { StatusIcon } from "./icons";

/** Settings › Automations. Admins only; the settings page checks that. */
export function AutomationsPanel() {
  const [rules, setRules] = useState<Automation[] | null>(null);
  const [status, setStatus] = useState<Status>("done");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Automation[]>("/api/automations")
      .then(setRules)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  async function add() {
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const rule = await api<Automation>("/api/automations", {
        method: "POST",
        body: { status, url: url.trim() },
      });
      setRules((list) => [...(list ?? []), rule]);
      setUrl("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api(`/api/automations/${id}`, { method: "DELETE" });
      setRules((list) => (list ?? []).filter((r) => r.id !== id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="flex flex-col">
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-[15px] font-medium">Automations</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          When a task reaches a status, the tracker POSTs JSON to the URL: the
          event, the old and new status, and the task. Each delivery is recorded
          in the task&apos;s activity log. Only http and https links are allowed.
        </p>
      </div>

      <div className="space-y-1.5 px-5">
        {rules === null && !error && (
          <p className="text-xs text-faint">Loading…</p>
        )}
        {rules?.length === 0 && (
          <p className="text-xs text-faint">No rules yet.</p>
        )}
        {rules?.map((r) => (
          <div
            key={r.id}
            className="flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-2 text-xs"
          >
            <StatusIcon status={r.status} className="size-3.5" />
            <span className="shrink-0 text-muted-foreground">
              When → {STATUS_META[r.status].label}
            </span>
            <span
              className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground"
              title={r.url}
            >
              {r.url}
            </span>
            <button
              type="button"
              aria-label={`Delete rule for ${STATUS_META[r.status].label}`}
              onClick={() => remove(r.id)}
              className="grid size-6 shrink-0 place-items-center rounded text-faint hover:bg-white/5 hover:text-[#f07590]"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
      </div>

      <form
        className="mt-3 flex flex-wrap items-center gap-2 border-t border-border px-5 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <select
          aria-label="Status that triggers the rule"
          value={status}
          onChange={(e) => setStatus(e.target.value as Status)}
          className="h-8 rounded-md border border-border-strong bg-surface-2 px-2 text-xs text-foreground"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_META[s].label}
            </option>
          ))}
        </select>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/hook"
          aria-label="Webhook URL"
          className="h-8 min-w-0 flex-1 rounded-md border border-border-strong bg-surface-2 px-2 text-xs text-foreground outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <Button type="submit" size="sm" disabled={!url.trim() || busy}>
          Add rule
        </Button>
        {error && (
          <p role="alert" className="w-full text-xs text-[#f07590]">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
