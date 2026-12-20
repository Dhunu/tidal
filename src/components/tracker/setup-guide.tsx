"use client";

import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, FolderKanban, Layers, Plus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  COLORS,
  type Color,
  type Me,
  type Project,
  type Workspace,
} from "@/lib/model";
import { COLOR_META, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Props = {
  me: Me;
  workspaces: Workspace[];
  projects: Project[];
  onCreateWorkspace: (name: string) => Promise<void>;
  onCreateProject: (input: {
    name: string;
    color: Color;
    workspaceId: string;
  }) => Promise<void>;
};

const STEPS = [
  { label: "Workspace", hint: "Where your team's work lives", icon: Layers },
  {
    label: "Project",
    hint: "Groups the tickets you track",
    icon: FolderKanban,
  },
] as const;

/** Blocks the board for an admin until the organisation has one workspace and one project (both mandatory). */
export function SetupGuide({
  me,
  workspaces,
  projects,
  onCreateWorkspace,
  onCreateProject,
}: Props) {
  const workspace = workspaces.find((w) => !w.archivedAt) ?? null;
  const completed = [workspace !== null, projects.length > 0];
  const step = completed.findIndex((ok) => !ok);
  const personal = me.orgKind === "personal";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6 px-6 py-10">
      <div>
        <p className="text-[11px] font-medium tracking-wide text-faint uppercase">
          Setup · {completed.filter(Boolean).length} of 2
        </p>
        <h2 className="mt-1 text-xl font-medium">
          {personal ? "Set up your work space" : `Set up ${me.orgName}`}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Every organisation starts with one workspace and one project. You can
          add more later.
        </p>
      </div>

      <ol aria-label="Setup steps" className="flex flex-col gap-3">
        {STEPS.map((s, i) => {
          const isDone = completed[i];
          const isCurrent = i === step;
          const Icon = s.icon;
          return (
            <li key={s.label} className="flex items-center gap-3">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs",
                  isDone && "border-primary bg-primary text-white",
                  isCurrent && "border-primary text-foreground",
                  !isDone && !isCurrent && "border-border text-faint",
                )}
              >
                {isDone ? (
                  <Check className="size-3.5" />
                ) : (
                  <Icon className="size-3.5" />
                )}
              </span>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-sm",
                    isDone || isCurrent ? "text-foreground" : "text-faint",
                  )}
                >
                  {i + 1}. {s.label}{" "}
                  {isDone && (
                    <span className="text-muted-foreground">· done</span>
                  )}
                </p>
                <p className="text-xs text-faint">{s.hint}</p>
              </div>
            </li>
          );
        })}
      </ol>

      <div
        className="h-1 overflow-hidden rounded-full bg-white/[0.06]"
        aria-hidden
      >
        <motion.div
          className="h-full rounded-full bg-primary"
          initial={false}
          animate={{
            width: `${(completed.filter(Boolean).length / 2) * 100}%`,
          }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={step}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.2 }}
          className="rounded-xl border border-border-strong bg-surface p-5"
        >
          {step === 0 && (
            <WorkspaceForm
              defaultName={personal ? "My work" : me.orgName}
              onCreate={onCreateWorkspace}
            />
          )}
          {step === 1 && workspace && (
            <ProjectForm
              defaultName={personal ? "General" : ""}
              workspaceId={workspace.id}
              onCreate={onCreateProject}
            />
          )}
        </motion.section>
      </AnimatePresence>
    </div>
  );
}

function WorkspaceForm({
  defaultName,
  onCreate,
}: {
  defaultName: string;
  onCreate: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onCreate(name.trim());
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <h3 className="text-[15px] font-medium">Name your workspace</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          A workspace is shared with the people you invite. Examples: “Product”,
          “Marketing”.
        </p>
      </div>
      <label
        htmlFor="setup-workspace"
        className="flex flex-col gap-1.5 text-xs text-muted-foreground"
      >
        Workspace name
        <Input
          id="setup-workspace"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          required
          autoFocus
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-[#f07590]">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !name.trim()}>
          Create workspace
        </Button>
      </div>
    </form>
  );
}

function ProjectForm({
  defaultName,
  workspaceId,
  onCreate,
}: {
  defaultName: string;
  workspaceId: string;
  onCreate: (input: {
    name: string;
    color: Color;
    workspaceId: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [color, setColor] = useState<Color>("violet");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onCreate({ name: name.trim(), color, workspaceId });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div>
        <h3 className="text-[15px] font-medium">Create your first project</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Tickets belong to a project. Pick a name and a colour you will
          recognise.
        </p>
      </div>
      <label
        htmlFor="setup-project"
        className="flex flex-col gap-1.5 text-xs text-muted-foreground"
      >
        Project name
        <Input
          id="setup-project"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Website relaunch"
          maxLength={60}
          required
          autoFocus
        />
      </label>
      <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
        <span id="setup-color-label">Colour</span>
        <div
          role="radiogroup"
          aria-labelledby="setup-color-label"
          className="flex flex-wrap gap-2"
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
                "flex size-7 items-center justify-center rounded-full transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-primary",
                color === c &&
                  "ring-2 ring-foreground ring-offset-2 ring-offset-surface",
              )}
            >
              <span className={cn("size-4 rounded-full", COLOR_META[c].dot)} />
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs text-[#f07590]">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={busy || !name.trim()}>
          Create project
        </Button>
      </div>
    </form>
  );
}

/** Optional next steps shown above the board once setup is complete. Dismissible. */
export function NextSteps({
  hasTasks,
  canInvite,
  onAddTicket,
  onInvite,
}: {
  hasTasks: boolean;
  canInvite: boolean;
  onAddTicket: () => void;
  onInvite: () => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || (hasTasks && !canInvite)) return null;
  return (
    <motion.div
      role="region"
      aria-label="Next steps"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-4 py-2 text-[13px]"
    >
      <span className="text-muted-foreground">Next:</span>
      {!hasTasks && (
        <Button size="sm" variant="outline" onClick={onAddTicket}>
          <Plus /> Add your first ticket
        </Button>
      )}
      {canInvite && (
        <Button size="sm" variant="outline" onClick={onInvite}>
          <Users /> Invite your team
        </Button>
      )}
      <button
        type="button"
        aria-label="Dismiss next steps"
        onClick={() => setDismissed(true)}
        className="ml-auto text-faint hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </motion.div>
  );
}
