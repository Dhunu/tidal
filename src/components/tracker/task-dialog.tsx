"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  CalendarDays,
  Flag,
  FolderOpen,
  UserRound,
  GitBranch,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  PRIORITIES,
  STATUSES,
  type Priority,
  type Project,
  type Status,
  type Tag,
  type Task,
  type TaskPayload,
} from "@/lib/model";
import { PRIORITY_META, STATUS_META, errorMessage, formatDue } from "@/lib/ui";
import { todayIso } from "@/lib/periods";
import { cn } from "@/lib/utils";
import { PriorityIcon, StatusIcon } from "./icons";
import { TaskThread } from "./task-thread";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task | null;
  defaultStatus: Status;
  projects: Project[];
  /** Admins and members, the only people a task can be assigned to. */
  people: { id: string; name: string }[];
  /** Every tag in every workspace. The picker shows the ones in this ticket's project's workspace. */
  tags: Tag[];
  /** Creates a tag in a workspace, or returns the existing one with that name. */
  onCreateTag: (workspaceId: string, name: string) => Promise<Tag>;
  /** Every task, for the parent picker and the subtask list. */
  tasks: Task[];
  defaultProjectId: string | null;
  onSave: (input: TaskPayload, id?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** Opens another task in this dialog (a subtask, or the parent from the breadcrumb). */
  onOpenTask: (task: Task) => void;
  /** Saves one field on any task right away (status toggles on subtask rows). */
  onPatch: (id: string, patch: Partial<TaskPayload>) => void;
  /** Creates a subtask under the parent, inheriting its project and period. */
  onAddSubtask: (parent: Task, title: string) => Promise<void>;
};

/** `wide` opens the ticket view almost full screen; the new-ticket and edit dialogs keep their size. */
export function TaskDialog({ wide = false, ...props }: Props & { wide?: boolean }) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        className={cn(
          "gap-0 overflow-hidden rounded-xl border-border-strong bg-surface p-0 shadow-[0_24px_80px_rgb(0_0_0/0.6)] max-w-none translate-y-0 sm:max-w-none",
          wide
            ? "top-[3vh] left-1/2 h-[94vh] w-[min(1216px,94vw)] -translate-x-1/2"
            : "top-[10%] w-[min(640px,calc(100vw-2rem))]",
        )}
      >
        {/* Keyed by task, so opening a subtask in place starts the form from that task. */}
        <DialogTitle className="sr-only">
          {props.task ? "Edit task" : "New task"}
        </DialogTitle>
        {wide ? (
          // The same layout as the ticket page: back link, ticket on the left, comments on the right.
          <div className="flex h-full min-h-0 flex-col px-8 py-6">
            <TaskForm key={props.task?.id ?? "new"} {...props} variant="page" />
          </div>
        ) : (
          <div className="max-h-[80vh] overflow-y-auto">
            <TaskForm key={props.task?.id ?? "new"} {...props} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A property chip: visible label plus an invisible native control on top for the picker. */
function Chip({
  icon,
  children,
  className,
}: {
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex h-7 items-center gap-1.5 rounded-md border border-border-strong bg-surface-2 px-2 text-xs text-foreground transition-colors hover:bg-surface-3 focus-within:ring-2 focus-within:ring-ring/60",
        className,
      )}
    >
      {icon}
      <span className="max-w-[12rem] truncate whitespace-nowrap">
        {children}
      </span>
    </span>
  );
}

/** A small control that wraps an icon and an invisible native select on top, so a click opens the picker. */
function Pick({
  children,
  label,
  className,
}: {
  children: ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative inline-flex size-5 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-white/[0.06] focus-within:ring-2 focus-within:ring-ring/60",
        className,
      )}
      title={label}
    >
      {children}
    </span>
  );
}

/**
 * One subtask. Click the status icon to pick a status, the flag for priority, the date for due date.
 * Double-click the title to rename; click it once to open the subtask. The bin asks for a second click.
 */
function SubtaskRow({
  sub,
  onOpen,
  onPatch,
  onDelete,
}: {
  sub: Task;
  onOpen: (task: Task) => void;
  onPatch: (id: string, patch: Partial<TaskPayload>) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(sub.title);
  const [confirming, setConfirming] = useState(false);
  const isDone = sub.status === "done";

  function startEdit() {
    setDraft(sub.title);
    setEditing(true);
  }

  // Blur ends the edit: Enter and Escape both blur, so a save happens once.
  function finishEdit() {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== sub.title) onPatch(sub.id, { title: next });
    else setDraft(sub.title);
  }

  return (
    <li className="group flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] hover:bg-white/[0.03]">
      <Pick label={`Status: ${STATUS_META[sub.status].label}`}>
        <StatusIcon status={sub.status} className="size-4" />
        <select
          aria-label={`Status of ${sub.title}`}
          value={sub.status}
          onChange={(e) =>
            onPatch(sub.id, { status: e.target.value as Status })
          }
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_META[s].label}
            </option>
          ))}
        </select>
      </Pick>

      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finishEdit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setDraft(sub.title);
              e.currentTarget.blur();
            }
          }}
          maxLength={200}
          aria-label="Subtask title"
          className="min-w-0 flex-1 rounded bg-transparent px-1 text-foreground ring-1 ring-ring/60 outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => onOpen(sub)}
          onDoubleClick={startEdit}
          title="Click to open · double-click to rename"
          className={cn(
            "min-w-0 flex-1 truncate rounded text-left hover:underline focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
            isDone && "text-muted-foreground line-through",
          )}
        >
          {sub.title}
        </button>
      )}

      <Pick label={`Priority: ${PRIORITY_META[sub.priority].label}`}>
        <PriorityIcon priority={sub.priority} className="size-3.5" />
        <select
          aria-label={`Priority of ${sub.title}`}
          value={sub.priority}
          onChange={(e) =>
            onPatch(sub.id, { priority: e.target.value as Priority })
          }
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_META[p].label}
            </option>
          ))}
        </select>
      </Pick>

      <label className="relative shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-xs tabular-nums hover:bg-white/[0.06] focus-within:ring-2 focus-within:ring-ring/60">
        <span
          className={
            sub.dueDate
              ? "text-muted-foreground"
              : "text-faint opacity-0 group-hover:opacity-100"
          }
        >
          {sub.dueDate ? formatDue(sub.dueDate) : "Due date"}
        </span>
        <input
          type="date"
          aria-label={`Due date of ${sub.title}`}
          value={sub.dueDate ?? ""}
          onChange={(e) => onPatch(sub.id, { dueDate: e.target.value || null })}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>

      <button
        type="button"
        onClick={() => (confirming ? onDelete(sub.id) : setConfirming(true))}
        onBlur={() => setConfirming(false)}
        aria-label={
          confirming ? `Confirm delete ${sub.title}` : `Delete ${sub.title}`
        }
        className={cn(
          "shrink-0 rounded p-1 text-faint opacity-0 transition-opacity hover:text-[#f07590] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
          confirming && "text-[11px] text-[#f07590] opacity-100",
        )}
      >
        {confirming ? "Delete?" : <Trash2 className="size-3.5" />}
      </button>
    </li>
  );
}

/**
 * Subtasks: progress, a row per subtask with status, priority, due date, rename and delete,
 * a "Hide done" toggle, and an "Add subtask" row where Enter creates one.
 */
function Subtasks({
  subtasks,
  onOpen,
  onPatch,
  onDelete,
  onAdd,
  flush = false,
}: {
  parent: Task;
  subtasks: Task[];
  onOpen: (task: Task) => void;
  onPatch: (id: string, patch: Partial<TaskPayload>) => void;
  onDelete: (id: string) => void;
  onAdd: (title: string) => Promise<void>;
  /** Page layout: no outer margin, the page sets the spacing. */
  flush?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hideDone, setHideDone] = useState(false);
  const done = subtasks.filter((s) => s.status === "done").length;
  const pct = subtasks.length ? Math.round((done / subtasks.length) * 100) : 0;
  const shown = hideDone
    ? subtasks.filter((s) => s.status !== "done")
    : subtasks;

  async function add() {
    const title = draft.trim();
    if (!title || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd(title);
      setDraft("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Subtasks" className={cn(!flush && "mx-5 mb-4")}>
      <div className="mb-2 flex items-center gap-3 text-xs">
        <h4 className="font-medium text-muted-foreground">Subtasks</h4>
        {subtasks.length > 0 && (
          <>
            <span className="tabular-nums text-faint">
              {done}/{subtasks.length}
            </span>
            <div
              className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Subtasks done"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
            {done > 0 && (
              <button
                type="button"
                aria-pressed={hideDone}
                onClick={() => setHideDone((v) => !v)}
                className="shrink-0 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-white/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                {hideDone ? "Show done" : "Hide done"}
              </button>
            )}
          </>
        )}
      </div>

      <ul className="space-y-0.5">
        {shown.map((s) => (
          <SubtaskRow
            key={s.id}
            sub={s}
            onOpen={onOpen}
            onPatch={onPatch}
            onDelete={onDelete}
          />
        ))}
        <li className="flex items-center gap-2 px-1.5 py-1 text-[13px]">
          <Plus className="size-4 shrink-0 text-faint" aria-hidden />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void add();
              }
              if (e.key === "Escape") setDraft("");
            }}
            placeholder="Add subtask"
            aria-label="Add subtask"
            aria-invalid={!!error || undefined}
            maxLength={200}
            disabled={busy}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
          />
        </li>
      </ul>
      {error && (
        <p role="alert" className="mt-1 px-1.5 text-xs text-[#f07590]">
          {error}
        </p>
      )}
    </section>
  );
}

/** Workspace tags for one ticket: click to toggle, type and Enter to create one. */
function TagPicker({
  available,
  selected,
  canCreate,
  onToggle,
  onCreate,
  flush = false,
}: {
  available: Tag[];
  selected: string[];
  canCreate: boolean;
  onToggle: (id: string) => void;
  onCreate: (name: string) => Promise<void>;
  /** Page layout: no outer margin, the page sets the spacing. */
  flush?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function create() {
    const name = draft.trim();
    if (!name || !canCreate) return;
    setError(null);
    try {
      await onCreate(name);
      setDraft("");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section aria-label="Tags" className={cn(!flush && "mx-5 mb-4")}>
      <h4 className="mb-2 text-xs font-medium text-muted-foreground">Tags</h4>
      <div className="flex flex-wrap items-center gap-1.5">
        {available.map((t) => {
          const on = selected.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(t.id)}
              className={cn(
                "h-6 rounded-md border px-2 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
                on
                  ? "border-primary bg-surface-3 text-foreground"
                  : "border-border-strong bg-surface-2 text-muted-foreground hover:bg-surface-3",
              )}
            >
              {t.name}
            </button>
          );
        })}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
            if (e.key === "Escape") setDraft("");
          }}
          placeholder={canCreate ? "New tag" : "Pick a project first"}
          aria-label="New tag"
          aria-invalid={!!error || undefined}
          aria-describedby={error ? "tag-error" : undefined}
          disabled={!canCreate}
          maxLength={30}
          className="h-6 w-36 rounded-md border border-dashed border-border-strong bg-transparent px-2 text-xs text-foreground outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
        />
      </div>
      {error && (
        <p id="tag-error" role="alert" className="mt-1 text-xs text-[#f07590]">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * Page autosave: text is sent once the user pauses, and anything still pending is sent when the page closes.
 * Only the changed fields are sent, so two edits never overwrite each other.
 */
function useAutosave(task: Task | null, onPatch: Props["onPatch"]) {
  const pending = useRef<Partial<TaskPayload>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ task, onPatch });
  useEffect(() => {
    latest.current = { task, onPatch };
  });

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const patch = pending.current;
    const current = latest.current;
    pending.current = {};
    if (current.task && Object.keys(patch).length > 0)
      current.onPatch(current.task.id, patch);
  }, []);

  const queue = useCallback(
    (patch: Partial<TaskPayload>) => {
      pending.current = { ...pending.current, ...patch };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 600);
    },
    [flush],
  );

  // The effect's cleanup runs on unmount, so leaving the page saves what is still pending.
  useEffect(() => flush, [flush]);

  return { queue, flush };
}

/** Delete as an icon: the first click arms it, the second deletes. */
function DeleteButton({ armed, disabled, onClick }: { armed: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={armed ? "Click again to delete this ticket" : "Delete ticket"}
      title={armed ? "Click again to delete this ticket" : "Delete ticket"}
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-md transition-colors disabled:opacity-50",
        armed
          ? "bg-[#f07590]/15 text-[#f07590]"
          : "text-muted-foreground hover:bg-white/5 hover:text-[#f07590]",
      )}
    >
      <Trash2 className="size-4" aria-hidden />
    </button>
  );
}

function TaskForm({
  task,
  tasks,
  people,
  tags,
  onCreateTag,
  defaultStatus,
  projects,
  defaultProjectId,
  onOpenChange,
  onSave,
  onDelete,
  onOpenTask,
  onPatch,
  onAddSubtask,
  variant = "dialog",
}: Props & { variant?: "dialog" | "page" }) {
  const page = variant === "page";
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [projectId, setProjectId] = useState(
    task?.projectId ?? defaultProjectId ?? "",
  );
  const [status, setStatus] = useState<Status>(task?.status ?? defaultStatus);
  const [priority, setPriority] = useState<Priority>(
    task?.priority ?? "medium",
  );
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [startDate, setStartDate] = useState(task?.startDate ?? todayIso());
  const [endDate, setEndDate] = useState(
    task?.endDate ?? task?.startDate ?? todayIso(),
  );
  const [parentId, setParentId] = useState(task?.parentId ?? "");
  const [assigneeId, setAssigneeId] = useState(task?.assigneeId ?? "");
  const [tagIds, setTagIds] = useState<string[]>(task?.tagIds ?? []);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // A delete waits three seconds for the second click, then disarms.
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);
  const [error, setError] = useState<string | null>(null);
  const autosave = useAutosave(task, onPatch);
  // Existing tickets autosave: text is debounced, dropdowns and toggles are sent at once. New tickets wait for Create.
  const autoSave = (patch: Partial<TaskPayload>) => {
    if (task) autosave.queue(patch);
  };
  const saveNow = (patch: Partial<TaskPayload>) => {
    if (task) onPatch(task.id, patch);
  };

  const projectName = projects.find((p) => p.id === projectId)?.name;
  // Tags belong to a workspace, so only this project's workspace offers them. Tags from elsewhere are not sent.
  const workspaceId =
    projects.find((p) => p.id === projectId)?.workspaceId ?? null;
  const available = tags.filter((t) => t.workspaceId === workspaceId);
  const selectedTagIds = tagIds.filter((id) =>
    available.some((t) => t.id === id),
  );
  async function createTag(name: string) {
    if (!workspaceId) return;
    const tag = await onCreateTag(workspaceId, name);
    const next = [...new Set([...selectedTagIds, tag.id])];
    setTagIds(next);
    saveNow({ tagIds: next });
  }
  const invalid = !title.trim();
  const parentChoices = tasks
    .filter((t) => t.id !== task?.id && t.status !== "done")
    .slice(0, 300);
  // The store lists tasks newest first; reversed, subtasks read oldest first, so new ones land at the bottom.
  const subtasks = task
    ? tasks.filter((t) => t.parentId === task.id).reverse()
    : [];
  const parent = task?.parentId
    ? tasks.find((t) => t.id === task.parentId)
    : undefined;

  async function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    const existingId = task?.id;
    // Existing tickets save as you go; Cmd/Ctrl+Enter only sends whatever text is still pending.
    if (existingId) return autosave.flush();
    if (invalid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          title: title.trim(),
          notes,
          projectId: projectId || null,
          status,
          priority,
          dueDate: dueDate || null,
          startDate,
          endDate,
          parentId: parentId || null,
          assigneeId: assigneeId || null,
          tagIds: selectedTagIds,
        },
        undefined,
      );
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  async function remove() {
    if (!task || saving) return;
    if (!confirming) return setConfirming(true);
    setSaving(true);
    try {
      await onDelete(task.id);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const chipClass = page ? "w-full" : undefined;
  const crumbs = (
    <div className="flex min-w-0 items-center gap-2 px-5 pt-4 text-xs text-muted-foreground">
      <span className="shrink-0">Tidal</span>
      <span className="shrink-0 text-faint">›</span>
      {parent && (
        <>
          <button
            type="button"
            onClick={() => onOpenTask(parent)}
            className="min-w-0 truncate rounded hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          >
            {parent.title}
          </button>
          <span className="shrink-0 text-faint">›</span>
        </>
      )}
      <span className="shrink-0">{task ? "Edit task" : "New task"}</span>
    </div>
  );
  // A wrapping, growing box: the whole title shows, on as many lines as it needs. Enter never adds a line.
  const titleField = (
    <textarea
      autoFocus={!page}
      rows={1}
      value={title}
      onChange={(e) => {
        setTitle(e.target.value);
        if (e.target.value.trim()) autoSave({ title: e.target.value.trim() });
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          if (!page || e.metaKey || e.ctrlKey) void submit(e);
        }
      }}
      placeholder="Task title"
      aria-label="Task title"
      aria-invalid={invalid && title !== "" ? true : undefined}
      maxLength={200}
      className={cn(
        "field-sizing-content w-full resize-none overflow-hidden bg-transparent leading-snug font-semibold tracking-tight break-words whitespace-pre-wrap text-foreground outline-none placeholder:text-faint",
        page ? "text-[28px]" : "text-[18px] font-medium",
      )}
    />
  );
  const notesField = (
    <textarea
      value={notes}
      onChange={(e) => {
        setNotes(e.target.value);
        autoSave({ notes: e.target.value });
      }}
      placeholder="Add a description…"
      aria-label="Description"
      rows={page ? 4 : 3}
      maxLength={5000}
      className={cn(
        "field-sizing-content w-full resize-none bg-transparent leading-relaxed break-words whitespace-pre-wrap text-muted-foreground outline-none placeholder:text-faint",
        page ? "min-h-24 text-[15px]" : "mt-2 text-[13px]",
      )}
    />
  );

  // Each property is one chip. The dialog lays them out in a wrapping row; the page lists them as labelled rows.
  const statusChip = (
    <Chip className={chipClass} icon={<StatusIcon status={status} />}>
      {STATUS_META[status].label}
      <select
        aria-label="Status"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as Status);
          saveNow({ status: e.target.value as Status });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_META[s].label}
          </option>
        ))}
      </select>
    </Chip>
  );
  const priorityChip = (
    <Chip
      className={chipClass}
      icon={<PriorityIcon priority={priority} className="size-3.5" />}
    >
      {PRIORITY_META[priority].label}
      <select
        aria-label="Priority"
        value={priority}
        onChange={(e) => {
          setPriority(e.target.value as Priority);
          saveNow({ priority: e.target.value as Priority });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {PRIORITIES.map((p) => (
          <option key={p} value={p}>
            {PRIORITY_META[p].label}
          </option>
        ))}
      </select>
    </Chip>
  );
  const assigneeChip = (
    <Chip
      className={chipClass}
      icon={<UserRound className="size-3.5 text-muted-foreground" />}
    >
      {people.find((p) => p.id === assigneeId)?.name ?? "Unassigned"}
      <select
        aria-label="Assignee"
        value={assigneeId}
        onChange={(e) => {
          setAssigneeId(e.target.value);
          saveNow({ assigneeId: e.target.value || null });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="">Unassigned</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </Chip>
  );
  const projectChip = (
    <Chip
      className={chipClass}
      icon={<FolderOpen className="size-3.5 text-muted-foreground" />}
    >
      {projectName ?? "No project"}
      <select
        aria-label="Project"
        value={projectId}
        onChange={(e) => {
          setProjectId(e.target.value);
          saveNow({ projectId: e.target.value || null });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="">No project</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </Chip>
  );
  const dueChip = (
    <Chip
      className={chipClass}
      icon={<CalendarDays className="size-3.5 text-muted-foreground" />}
    >
      {dueDate ? formatDue(dueDate) : "Due date"}
      <input
        type="date"
        aria-label="Due date"
        value={dueDate}
        onChange={(e) => {
          setDueDate(e.target.value);
          saveNow({ dueDate: e.target.value || null });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </Chip>
  );
  const parentChip = (
    <Chip
      className={chipClass}
      icon={<GitBranch className="size-3.5 text-muted-foreground" />}
    >
      {parentId
        ? (tasks.find((t) => t.id === parentId)?.title ?? "Parent task")
        : "No parent"}
      <select
        aria-label="Parent task"
        value={parentId}
        onChange={(e) => {
          setParentId(e.target.value);
          saveNow({ parentId: e.target.value || null });
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="">No parent</option>
        {parentChoices.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
          </option>
        ))}
      </select>
    </Chip>
  );

  // Start and end date. Moving the start past the end moves the end with it, so a ticket never ends before it starts.
  const dateClass = cn(
    "h-7 rounded-md border border-border-strong bg-surface-2 px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
    page ? "w-full" : "w-40",
  );
  const startInput = (
    <input
      type="date"
      aria-label="Start date"
      value={startDate}
      onChange={(e) => {
        const next = e.target.value;
        if (!next) return;
        setStartDate(next);
        if (endDate < next) {
          setEndDate(next);
          saveNow({ startDate: next, endDate: next });
        } else {
          saveNow({ startDate: next });
        }
      }}
      className={dateClass}
    />
  );
  const endInput = (
    <input
      type="date"
      aria-label="End date"
      value={endDate}
      min={startDate}
      onChange={(e) => {
        const next = e.target.value;
        if (!next) return;
        setEndDate(next);
        saveNow({ endDate: next });
      }}
      className={dateClass}
    />
  );
  const dateFields = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <label className="flex items-center gap-2">
        Start
        {startInput}
      </label>
      <label className="flex items-center gap-2">
        End
        {endInput}
      </label>
    </div>
  );
  const tagPicker = (
    <TagPicker
      available={available}
      selected={selectedTagIds}
      canCreate={workspaceId !== null}
      flush={page}
      onToggle={(id) => {
        const next = selectedTagIds.includes(id)
          ? selectedTagIds.filter((x) => x !== id)
          : [...selectedTagIds, id];
        setTagIds(next);
        saveNow({ tagIds: next });
      }}
      onCreate={createTag}
    />
  );
  const subtaskList = task && (
    <Subtasks
      parent={task}
      subtasks={subtasks}
      onOpen={onOpenTask}
      onPatch={onPatch}
      onDelete={onDelete}
      onAdd={(title) => onAddSubtask(task, title)}
      flush={page}
    />
  );
  const errorNote = error && (
    <p
      role="alert"
      className={cn(
        "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]",
        !page && "mx-5 mb-3",
      )}
    >
      {error}
    </p>
  );

  if (page) {
    // The ticket as a page: a back link, then the title, description, properties, tags and subtasks in the
    // main column, with comments and activity in a sidebar on the right.
    const propRow = (label: string, control: ReactNode) => (
      <div className="grid grid-cols-[104px_minmax(0,1fr)] items-center gap-3 rounded-md px-2 py-1.5 hover:bg-white/[0.02]">
        <span className="text-[13px] text-muted-foreground">{label}</span>
        <div className="min-w-0">{control}</div>
      </div>
    );
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-8">
        <nav
          aria-label="Ticket navigation"
          className="flex min-w-0 items-center gap-1 text-[13px] text-muted-foreground"
        >
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 hover:bg-white/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Back
          </button>
          {parent && (
            <>
              <span className="shrink-0 text-faint" aria-hidden>
                /
              </span>
              <button
                type="button"
                onClick={() => onOpenTask(parent)}
                className="min-w-0 truncate rounded px-1.5 py-0.5 hover:bg-white/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                {parent.title}
              </button>
            </>
          )}
          <span className="ml-auto" />
          {task && <DeleteButton armed={confirming} disabled={saving} onClick={remove} />}
        </nav>

        {/* On desktop the two columns share the window height: the ticket scrolls on the left, the thread on the right. */}
        <div className="grid min-h-0 flex-1 items-stretch gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[minmax(0,1fr)]">
          <div className="flex min-h-0 min-w-0 flex-col gap-8 overflow-y-auto pb-6">
            <div className="flex flex-col gap-3">
              {titleField}
              {notesField}
            </div>

            <div
              className="grid gap-x-8 gap-y-0.5 sm:grid-cols-2"
              aria-label="Ticket properties"
            >
              {propRow("Status", statusChip)}
              {propRow("Priority", priorityChip)}
              {propRow("Assignee", assigneeChip)}
              {propRow("Project", projectChip)}
              {propRow("Due date", dueChip)}
              {propRow("Parent", parentChip)}
              {propRow("Starts", startInput)}
              {propRow("Ends", endInput)}
            </div>
            {tagPicker}

            {subtaskList}
            {errorNote}

          </div>

          <aside
            aria-label="Comments and activity sidebar"
            className="flex h-[min(70vh,640px)] min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-surface-2/40 lg:h-auto"
          >
            {task && <TaskThread taskId={task.id} />}
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <form onSubmit={submit} noValidate className="flex flex-col">
        {crumbs}
        <div className="px-5 pt-3">
          {titleField}
          {notesField}
        </div>
        <div className="flex flex-wrap gap-1.5 px-5 pt-2 pb-3">
          {statusChip}
          {priorityChip}
          {assigneeChip}
          {projectChip}
          {dueChip}
          {parentChip}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
          {dateFields}
        </div>
        {tagPicker}
        {subtaskList}
        {errorNote}

        <div className="flex items-center justify-between border-t border-border px-4 py-2.5">
          {task ? (
            <DeleteButton armed={confirming} disabled={saving} onClick={remove} />
          ) : (
            <>
              <span className="flex items-center gap-1.5 text-[11px] text-faint">
                <Flag className="size-3" /> Press ⌘↵ to create
              </span>
              <Button type="submit" size="sm" disabled={invalid || saving}>
                Create task
              </Button>
            </>
          )}
        </div>
      </form>

      {task && (
        <div className="flex h-[420px] flex-col border-t border-border">
          <TaskThread taskId={task.id} />
        </div>
      )}
    </div>
  );
}
