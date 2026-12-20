"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { STATUSES, type Project, type Status, type Task } from "@/lib/model";
import {
  COLOR_META,
  PRIORITY_META,
  STATUS_META,
  formatDue,
  isOverdue,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { PriorityIcon, StatusIcon } from "./icons";
import { AssigneeChip, type Person } from "./assignee";

export function sortTasks(status: Status, list: Task[]) {
  return [...list].sort((a, b) => {
    // The board's manual order comes first; tickets never placed by hand all share 0 and fall through.
    if (a.position !== b.position) return a.position - b.position;
    if (status === "done")
      return (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
    const byPriority =
      PRIORITY_META[b.priority].rank - PRIORITY_META[a.priority].rank;
    if (byPriority) return byPriority;
    return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  });
}

/** Rows drawn per group before "Show all". Every row is in the DOM, so this keeps large lists responsive. */
export const PAGE_SIZE = 60;

type Props = {
  tasks: Task[];
  projects: Project[];
  people: Person[];
  collapsed: Record<string, boolean>;
  onToggleGroup: (status: Status) => void;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onAddIn: (status: Status) => void;
  onQuickAdd: (title: string) => Promise<void>;
  quickAddRef: React.RefObject<HTMLInputElement | null>;
};

export function ListView({
  tasks,
  projects,
  people,
  collapsed,
  onToggleGroup,
  onOpen,
  onToggle,
  onAddIn,
  onQuickAdd,
  quickAddRef,
}: Props) {
  const [showAll, setShowAll] = useState<Partial<Record<Status, boolean>>>({});
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const personNameById = new Map(people.map((p) => [p.id, p.name]));

  return (
    <div className="pb-10">
      <QuickAdd inputRef={quickAddRef} onAdd={onQuickAdd} />

      {STATUSES.map((status) => {
        const items = sortTasks(
          status,
          tasks.filter((t) => t.status === status),
        );
        const isOpen = !collapsed[status];
        const label = STATUS_META[status].label;
        return (
          <section key={status} className="mt-2" aria-label={label}>
            <div className="group/head flex h-8 items-center gap-2 px-4">
              <button
                type="button"
                onClick={() => onToggleGroup(status)}
                aria-expanded={isOpen}
                className="flex items-center gap-2 rounded px-1 py-0.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 text-faint transition-transform duration-150",
                    isOpen && "rotate-90",
                  )}
                  aria-hidden
                />
                <StatusIcon status={status} />
                <span className="font-medium text-foreground">{label}</span>
                <span className="text-[12px] tabular-nums text-faint">
                  {items.length}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Add task to ${label}`}
                onClick={() => onAddIn(status)}
                className="grid size-5 place-items-center rounded text-faint opacity-0 transition-opacity hover:bg-white/5 hover:text-foreground group-hover/head:opacity-100 focus-visible:opacity-100"
              >
                <Plus className="size-3.5" />
              </button>
            </div>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.ul
                  key="rows"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <AnimatePresence initial={false}>
                    {(showAll[status] ? items : items.slice(0, PAGE_SIZE)).map((task) => (
                      <Row
                        key={task.id}
                        task={task}
                        assigneeName={task.assigneeId ? (personNameById.get(task.assigneeId) ?? null) : null}
                        project={
                          task.projectId
                            ? projectById.get(task.projectId)
                            : undefined
                        }
                        onOpen={onOpen}
                        onToggle={onToggle}
                      />
                    ))}
                  </AnimatePresence>
                  {items.length > PAGE_SIZE && !showAll[status] && (
                    <li className="px-4 py-1.5 pl-[60px]">
                      <button type="button" onClick={() => setShowAll((c) => ({ ...c, [status]: true }))} className="text-xs text-muted-foreground hover:text-foreground">
                        Show all {items.length} {label}
                      </button>
                    </li>
                  )}
                  {items.length === 0 && (
                    <li className="px-4 py-1.5 pl-[60px] text-xs text-faint">
                      No tasks
                    </li>
                  )}
                </motion.ul>
              )}
            </AnimatePresence>
          </section>
        );
      })}
    </div>
  );
}

function QuickAdd({
  inputRef,
  onAdd,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onAdd: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    await onAdd(value);
    setTitle("");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="px-4 pt-2 pb-1">
      <label className="group flex h-9 items-center gap-2.5 rounded-md border border-transparent px-2 transition-colors focus-within:border-border-strong focus-within:bg-surface hover:bg-white/[0.02]">
        <Plus
          className="size-3.5 text-faint group-focus-within:text-foreground"
          aria-hidden
        />
        <span className="sr-only">New task title. Press Enter to create.</span>
        <input
          ref={inputRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task…"
          maxLength={200}
          className="h-full w-full bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
        />
        <kbd className="kbd opacity-0 transition-opacity group-focus-within:opacity-100">
          ↵
        </kbd>
      </label>
    </form>
  );
}

function Row({
  task,
  project,
  assigneeName,
  onOpen,
  onToggle,
}: {
  task: Task;
  project?: Project;
  assigneeName: string | null;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
}) {
  const done = task.status === "done";
  const overdue = isOverdue(task);

  return (
    <motion.li
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.15 }}
      className="group mx-2 flex h-9 items-center gap-2 rounded-md pr-3 pl-2 transition-colors hover:bg-white/[0.03] focus-within:bg-white/[0.03]"
    >
      <button
        type="button"
        aria-label={
          done ? `Reopen "${task.title}"` : `Complete "${task.title}"`
        }
        onClick={() => onToggle(task)}
        className="grid size-5 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95"
      >
        <StatusIcon status={task.status} />
      </button>

      <button
        type="button"
        onClick={() => onOpen(task)}
        className="flex h-full min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span
          className={cn(
            "truncate text-[13px]",
            done
              ? "text-muted-foreground line-through decoration-faint"
              : "text-foreground",
          )}
        >
          {task.title}
        </span>
      </button>

      <span className="flex w-36 shrink-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
        {project ? (
          <>
            <span
              className={cn(
                "size-2 shrink-0 rounded-[3px]",
                COLOR_META[project.color].dot,
              )}
              aria-hidden
            />
            <span className="truncate">{project.name}</span>
          </>
        ) : null}
      </span>

      <span className="flex w-28 shrink-0 items-center text-xs">
        <AssigneeChip name={assigneeName} className="w-full text-xs text-muted-foreground" />
      </span>

      <span
        className={cn(
          "w-16 shrink-0 text-right text-xs tabular-nums",
          overdue ? "text-[#f07590]" : "text-muted-foreground",
        )}
      >
        {task.dueDate ? formatDue(task.dueDate) : ""}
      </span>

      <span className="grid w-4 shrink-0 place-items-center">
        <PriorityIcon priority={task.priority} />
      </span>
    </motion.li>
  );
}
