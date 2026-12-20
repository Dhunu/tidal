"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Project, TaskPayload } from "@/lib/model";
import { csvToTasks } from "@/lib/csv";
import { errorMessage } from "@/lib/ui";

const EXAMPLE = `title,status,priority,due,project,period,notes
Pricing page copy,doing,high,2026-12-20,example.com,2026-12,Check with marketing
Q3 invoice review,todo,medium,,admin-v2,2026-Q4,`;

/** Settings › Import from sheet. Writes tasks, so the settings page shows it to editors only. */
export function ImportPanel({
  projects,
  onImport,
}: {
  projects: Project[];
  onImport: (tasks: TaskPayload[]) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<number | null>(null);
  const preview = useMemo(
    () => (text.trim() ? csvToTasks(text, projects) : null),
    [text, projects],
  );

  async function run() {
    if (!preview?.tasks.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onImport(preview.tasks);
      setImported(preview.tasks.length);
      setText("");
      setBusy(false);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col">
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-[15px] font-medium">Import from a sheet</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Paste a CSV or copy cells from any tool (ClickUp, Jira, Asana, Trello,
          Linear, GitHub, a sheet). Needs a title column (Title, Name, Task,
          Summary or Subject). Status and priority words are mapped (e.g.
          &ldquo;In Progress&rdquo;, &ldquo;Highest&rdquo;, &ldquo;P2&rdquo;).
          Dates must be YYYY-MM-DD or an ISO timestamp.
        </p>
      </div>

      <div className="px-5">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="CSV to import"
          rows={9}
          placeholder={EXAMPLE}
          className="w-full resize-none rounded-md border border-border-strong bg-surface-2 p-3 font-mono text-[12px] leading-relaxed text-foreground outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setText(EXAMPLE)}
            className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Insert example
          </button>
          {imported !== null && !preview && (
            <span className="text-xs text-muted-foreground" role="status">
              Imported {imported} {imported === 1 ? "task" : "tasks"}.
            </span>
          )}
          {preview && (
            <span className="text-xs text-muted-foreground" role="status">
              {preview.tasks.length}{" "}
              {preview.tasks.length === 1 ? "task" : "tasks"} ready
            </span>
          )}
        </div>
        {preview && preview.columns.used.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Reading: {preview.columns.used.join(", ")}
            {preview.columns.ignored.length > 0 && (
              <> · Ignoring: {preview.columns.ignored.join(", ")}</>
            )}
          </p>
        )}
      </div>

      {preview && preview.problems.length > 0 && (
        <ul className="mx-5 mt-3 max-h-32 space-y-1 overflow-y-auto rounded-md border border-border bg-surface-2 p-3 text-xs text-muted-foreground">
          {preview.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mx-5 mt-3 text-xs text-[#f07590]">
          {error}
        </p>
      )}

      <div className="mt-4 flex items-center justify-end gap-1.5 border-t border-border px-4 py-2.5">
        <Button
          type="button"
          size="sm"
          onClick={run}
          disabled={!preview?.tasks.length || busy}
        >
          Import {preview?.tasks.length ?? 0}
        </Button>
      </div>
    </div>
  );
}
