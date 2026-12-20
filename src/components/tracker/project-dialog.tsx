"use client";

import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { COLORS, type Color, type Project, type Workspace } from "@/lib/model";
import { COLOR_META, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project | null;
  workspaces: Workspace[];
  /** Preselected workspace for a new project (the group the "+" was clicked in). */
  defaultWorkspaceId: string | null;
  onSave: (
    input: { name: string; color: Color; workspaceId: string },
    id?: string,
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** False for the last project in the organisation: it cannot be deleted. */
  canDelete?: boolean;
};

export function ProjectDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="top-[20%] w-[min(480px,calc(100vw-2rem))] max-w-none translate-y-0 gap-0 overflow-hidden rounded-xl border-border-strong bg-surface p-0 shadow-[0_24px_80px_rgb(0_0_0/0.6)] sm:max-w-none">
        <ProjectForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ProjectForm({
  project,
  workspaces,
  defaultWorkspaceId,
  onOpenChange,
  onSave,
  onDelete,
  canDelete = true,
}: Props) {
  const [name, setName] = useState(project?.name ?? "");
  const [color, setColor] = useState<Color>(project?.color ?? "violet");
  const [workspaceId, setWorkspaceId] = useState(
    project?.workspaceId ?? defaultWorkspaceId ?? workspaces[0]?.id ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !workspaceId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), color, workspaceId }, project?.id);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  async function remove() {
    if (!project || saving) return;
    if (!confirming) return setConfirming(true);
    setSaving(true);
    try {
      await onDelete(project.id);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col">
      <div className="flex items-center gap-2 px-5 pt-4 text-xs text-muted-foreground">
        <span>Tidal</span>
        <span className="text-faint">›</span>
        <span>{project ? "Edit project" : "New project"}</span>
      </div>

      <div className="px-5 pt-3 pb-4">
        <DialogTitle className="sr-only">
          {project ? "Edit project" : "New project"}
        </DialogTitle>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Project name, e.g. acme-ads-web"
          aria-label="Project name"
          maxLength={60}
          className="w-full bg-transparent text-[18px] font-medium tracking-tight text-foreground outline-none placeholder:text-faint"
        />

        <div
          role="radiogroup"
          aria-label="Color"
          className="mt-4 flex flex-wrap gap-2"
        >
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              onClick={() => setColor(c)}
              className={cn(
                "size-5 rounded-[5px] transition-transform hover:scale-110",
                COLOR_META[c].dot,
                color === c &&
                  "ring-2 ring-foreground ring-offset-2 ring-offset-surface",
              )}
            />
          ))}
        </div>

        <label className="mt-4 flex items-center gap-2 text-[13px] text-muted-foreground">
          Workspace
          <select
            value={workspaceId}
            onChange={(e) => setWorkspaceId(e.target.value)}
            aria-label="Workspace"
            className="h-7 rounded-md border border-border-strong bg-surface-2 px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p
          role="alert"
          className="mx-5 mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]"
        >
          {error}
        </p>
      )}

      <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
        {project ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={remove}
            disabled={saving || !canDelete}
            title={
              canDelete
                ? undefined
                : "Keep at least one project. Create another one before deleting this one."
            }
            className="text-muted-foreground hover:text-[#f07590]"
          >
            <Trash2 />
            {confirming ? "Click again to delete" : "Delete"}
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={!name.trim() || saving}>
            {project ? "Save" : "Create project"}
          </Button>
        </div>
      </div>
    </form>
  );
}
