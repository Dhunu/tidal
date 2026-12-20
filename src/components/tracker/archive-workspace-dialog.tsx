"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Workspace } from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";

type Summary = {
  name: string;
  projects: { id: string; name: string; openTickets: number }[];
  openTickets: number;
};

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Shows what archiving hides before it happens: each project and its open tickets. Nothing is deleted. */
export function ArchiveWorkspaceDialog({
  workspace,
  onOpenChange,
  onArchived,
}: {
  workspace: Workspace | null;
  onOpenChange: (open: boolean) => void;
  onArchived: () => Promise<void>;
}) {
  return (
    <Dialog open={workspace !== null} onOpenChange={onOpenChange}>
      <DialogContent className="top-[20%] w-[min(480px,calc(100vw-2rem))] max-w-none translate-y-0 gap-0 overflow-hidden rounded-xl border-border-strong bg-surface p-0 shadow-[0_24px_80px_rgb(0_0_0/0.6)] sm:max-w-none">
        {workspace && (
          <ArchiveForm
            key={workspace.id}
            workspace={workspace}
            onOpenChange={onOpenChange}
            onArchived={onArchived}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ArchiveForm({
  workspace,
  onOpenChange,
  onArchived,
}: {
  workspace: Workspace;
  onOpenChange: (open: boolean) => void;
  onArchived: () => Promise<void>;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<Summary>(`/api/workspaces/${workspace.id}/archive`)
      .then((s) => live && setSummary(s))
      .catch((e: unknown) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [workspace.id]);

  async function archive() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/workspaces/${workspace.id}/archive`, { method: "POST" });
      await onArchived();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-5 pt-4 text-xs text-muted-foreground">
        <span>Tidal</span>
        <span className="text-faint">›</span>
        <span>Archive workspace</span>
      </div>

      <div className="px-5 pt-3 pb-4">
        <DialogTitle className="text-[16px] font-medium tracking-tight">
          Archive {workspace.name}?
        </DialogTitle>
        {!summary && !error && (
          <p className="mt-3 text-[13px] text-muted-foreground">
            Checking what this hides…
          </p>
        )}
        {summary && (
          <>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              This hides{" "}
              {plural(summary.projects.length, "project", "projects")} and{" "}
              {plural(summary.openTickets, "open ticket", "open tickets")} from
              everyone. Nothing is deleted, and an admin can restore the
              workspace from Archived.
            </p>
            <ul
              aria-label="Projects in this workspace"
              className="mt-3 max-h-60 space-y-1 overflow-y-auto"
            >
              {summary.projects.length === 0 && (
                <li className="text-[13px] text-faint">
                  No projects in this workspace.
                </li>
              )}
              {summary.projects.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-md bg-surface-2 px-3 py-1.5 text-[13px]"
                >
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {p.openTickets} open
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]"
          >
            {error}
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!summary || busy}
          onClick={() => void archive()}
        >
          {busy ? "Archiving…" : "Archive workspace"}
        </Button>
      </div>
    </div>
  );
}
