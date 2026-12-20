"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, WrapText } from "lucide-react";
import {
  PRIORITIES,
  STATUSES,
  type Priority,
  type Project,
  type Status,
  type Task,
  type TaskPayload,
} from "@/lib/model";
import { COLOR_META, PRIORITY_META, STATUS_META, formatDue } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { PriorityIcon, StatusIcon } from "./icons";
import { AssigneeChip, type Person } from "./assignee";

type ColKey =
  "title" | "status" | "priority" | "projectId" | "assigneeId" | "dueDate" | "notes";
type Kind = "text" | "status" | "priority" | "project" | "assignee" | "date";

const COLS: {
  key: ColKey;
  label: string;
  w: number;
  kind: Kind;
  placeholder: string;
}[] = [
  {
    key: "title",
    label: "Title",
    w: 380,
    kind: "text",
    placeholder: "Untitled",
  },
  { key: "status", label: "Status", w: 150, kind: "status", placeholder: "" },
  {
    key: "priority",
    label: "Priority",
    w: 140,
    kind: "priority",
    placeholder: "",
  },
  {
    key: "projectId",
    label: "Project",
    w: 170,
    kind: "project",
    placeholder: "",
  },
  { key: "assigneeId", label: "Assignee", w: 160, kind: "assignee", placeholder: "" },
  { key: "dueDate", label: "Due date", w: 140, kind: "date", placeholder: "" },
  {
    key: "notes",
    label: "Notes",
    w: 380,
    kind: "text",
    placeholder: "Add notes",
  },
];
const GUTTER = 48;
const TEMPLATE = `${GUTTER}px ${COLS.map((c, i) => (i === COLS.length - 1 ? `minmax(${c.w}px, 1fr)` : `${c.w}px`)).join(" ")}`;

type Sort = { key: ColKey; dir: "asc" | "desc" };

const WRAP_KEY = "tracker.sheet.wrap";

const WRAP_EVENT = "sheet-wrap-change";

/** The stored value as a string: useSyncExternalStore needs the same snapshot until something changes. */
function readWrapRaw(): string {
  try {
    return localStorage.getItem(WRAP_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

/** Columns with wrap on. Unknown or malformed values are ignored. */
function parseWrapped(raw: string): ColKey[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v)
      ? COLS.map((c) => c.key).filter((k) => v.includes(k))
      : [];
  } catch {
    return [];
  }
}

function subscribeWrap(onChange: () => void) {
  window.addEventListener(WRAP_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(WRAP_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function compareBy(
  key: ColKey,
  a: Task,
  b: Task,
  projectById: Map<string, Project>,
  personById: Map<string, Person>,
): number {
  switch (key) {
    case "title":
      return a.title.localeCompare(b.title);
    case "notes":
      return a.notes.localeCompare(b.notes);
    case "status":
      return STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status);
    case "priority":
      return PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
    case "projectId": {
      const an = a.projectId ? (projectById.get(a.projectId)?.name ?? "") : "";
      const bn = b.projectId ? (projectById.get(b.projectId)?.name ?? "") : "";
      return an.localeCompare(bn);
    }
    case "assigneeId": {
      // Unassigned sorts last.
      const an = a.assigneeId ? (personById.get(a.assigneeId)?.name ?? "") : "";
      const bn = b.assigneeId ? (personById.get(b.assigneeId)?.name ?? "") : "";
      if (!an && !bn) return 0;
      if (!an) return 1;
      if (!bn) return -1;
      return an.localeCompare(bn);
    }
    case "dueDate":
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1; // empty dates sort last
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
  }
}

type Props = {
  tasks: Task[];
  projects: Project[];
  people: Person[];
  onPatch: (id: string, patch: Partial<TaskPayload>) => void;
  onDelete: (id: string) => void;
  onCreate: () => Promise<Task | null>;
};

export function SheetView({
  tasks,
  projects,
  people,
  onPatch,
  onDelete,
  onCreate,
}: Props) {
  const [sort, setSort] = useState<Sort | null>(null);
  // Saved in localStorage. The server render has no storage, so it starts with nothing wrapped.
  const wrapRaw = useSyncExternalStore(subscribeWrap, readWrapRaw, () => "[]");
  const wrapped = useMemo(() => parseWrapped(wrapRaw), [wrapRaw]);
  const [active, setActive] = useState<{ id: string; col: number } | null>(
    null,
  );
  // seed: typed character that starts the edit, or null to edit the existing value (select all).
  const [edit, setEdit] = useState<{
    id: string;
    col: number;
    seed: string | null;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );
  const personById = useMemo(
    () => new Map(people.map((p) => [p.id, p])),
    [people],
  );

  function toggleWrap(key: ColKey) {
    const next = wrapped.includes(key)
      ? wrapped.filter((k) => k !== key)
      : [...wrapped, key];
    try {
      localStorage.setItem(WRAP_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: wrap still works for this session */
    }
    window.dispatchEvent(new Event(WRAP_EVENT));
  }

  const rows = useMemo(() => {
    if (!sort) return tasks;
    return [...tasks].sort((a, b) => {
      const c = compareBy(sort.key, a, b, projectById, personById);
      return sort.dir === "asc" ? c : -c;
    });
  }, [tasks, sort, projectById, personById]);

  const rowIndex = (id: string) => rows.findIndex((t) => t.id === id);

  function move(dr: number, dc: number) {
    if (!active || rows.length === 0) return;
    const r = Math.max(0, Math.min(rows.length - 1, rowIndex(active.id) + dr));
    const c = Math.max(0, Math.min(COLS.length - 1, active.col + dc));
    setEdit(null);
    setActive({ id: rows[r].id, col: c });
  }

  // Keep DOM focus on the active cell's focusable element so keyboard input lands there.
  useEffect(() => {
    if (!active || edit) return;
    const el = containerRef.current?.querySelector<HTMLElement>(
      `[data-cell="${active.id}:${active.col}"] [data-focus]`,
    );
    if (el && document.activeElement !== el) el.focus();
  }, [active, edit]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (edit) return; // the text editor handles its own keys
    if (!active) {
      if (rows[0] && e.key.startsWith("Arrow")) {
        e.preventDefault();
        setActive({ id: rows[0].id, col: 0 });
      }
      return;
    }
    const col = COLS[active.col];
    const row = rows[rowIndex(active.id)];
    if (!row) return;

    switch (e.key) {
      case "ArrowUp":
        e.preventDefault();
        return move(-1, 0);
      case "ArrowDown":
        e.preventDefault();
        return move(1, 0);
      case "ArrowLeft":
        e.preventDefault();
        return move(0, -1);
      case "ArrowRight":
        e.preventDefault();
        return move(0, 1);
      case "Tab":
        e.preventDefault();
        return move(0, e.shiftKey ? -1 : 1);
      case "Enter":
        e.preventDefault();
        if (col.kind === "text")
          return setEdit({ id: row.id, col: active.col, seed: null });
        if (col.kind === "date" && e.target instanceof HTMLInputElement) {
          try {
            e.target.showPicker();
          } catch {
            /* browsers without showPicker: the input itself is still usable */
          }
        }
        return;
      case "Backspace":
      case "Delete":
        if (col.key === "notes") {
          e.preventDefault();
          onPatch(row.id, { notes: "" });
        }
        return;
    }

    // Typing on a text cell starts editing with that character (like a spreadsheet).
    if (
      col.kind === "text" &&
      e.key.length === 1 &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      e.preventDefault();
      setEdit({ id: row.id, col: active.col, seed: e.key });
    }
  }

  function finishEdit(
    task: Task,
    col: ColKey,
    save: boolean,
    value: string,
    step?: [number, number],
  ) {
    setEdit(null);
    if (save) {
      const next = col === "title" ? value.trim() : value;
      const current = col === "title" ? task.title : String(task[col] ?? "");
      // An empty title is not saved; the cell reverts to the stored value.
      if (next !== current && !(col === "title" && !next)) {
        onPatch(task.id, { [col]: next } as Partial<TaskPayload>);
      }
    }
    if (step) move(step[0], step[1]);
  }

  async function newRow() {
    const t = await onCreate();
    if (!t) return;
    setActive({ id: t.id, col: 0 });
    setEdit({ id: t.id, col: 0, seed: null });
  }

  function cycleSort(key: ColKey) {
    setSort((s) => {
      if (!s || s.key !== key) return { key, dir: "asc" };
      if (s.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }

  return (
    <div
      ref={containerRef}
      onKeyDown={onKeyDown}
      className="min-h-0 flex-1 overflow-auto"
    >
      <div
        role="grid"
        aria-label="Tasks"
        aria-rowcount={rows.length + 1}
        className="w-full"
      >
        <div
          role="row"
          className="sticky top-0 z-10 grid bg-surface"
          style={{ gridTemplateColumns: TEMPLATE }}
        >
          <div
            role="columnheader"
            className="h-8 border-r border-b border-border"
          />
          {COLS.map((c) => (
            <div
              key={c.key}
              role="columnheader"
              aria-sort={
                sort?.key === c.key
                  ? sort.dir === "asc"
                    ? "ascending"
                    : "descending"
                  : undefined
              }
              className="flex h-8 items-center border-r border-b border-border px-2"
            >
              <button
                type="button"
                onClick={() => cycleSort(c.key)}
                className="flex min-w-0 items-center gap-1 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {c.label}
                {sort?.key === c.key &&
                  (sort.dir === "asc" ? (
                    <ArrowUp className="size-3" />
                  ) : (
                    <ArrowDown className="size-3" />
                  ))}
              </button>
              <button
                type="button"
                aria-pressed={wrapped.includes(c.key)}
                aria-label={`Wrap text in ${c.label}`}
                title="Wrap text"
                onClick={() => toggleWrap(c.key)}
                className={cn(
                  "ml-auto flex size-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-white/[0.06]",
                  wrapped.includes(c.key)
                    ? "text-primary"
                    : "text-faint hover:text-foreground",
                )}
              >
                <WrapText className="size-3.5" aria-hidden />
              </button>
            </div>
          ))}
        </div>

        {rows.map((task, index) => (
          <Row
            key={task.id}
            task={task}
            people={people}
            index={index}
            activeCol={active?.id === task.id ? active.col : null}
            editing={edit?.id === task.id ? edit : null}
            wrapped={wrapped}
            projects={projects}
            onActivate={(col) =>
              setActive((prev) =>
                prev?.id === task.id && prev.col === col
                  ? prev
                  : { id: task.id, col },
              )
            }
            onStartEdit={(col, seed) => setEdit({ id: task.id, col, seed })}
            onFinish={(col, save, value, step) =>
              finishEdit(task, COLS[col].key, save, value, step)
            }
            onPatch={onPatch}
            onDelete={(t) => {
              if (window.confirm(`Delete “${t.title}”?`)) onDelete(t.id);
            }}
          />
        ))}

        <div className="sticky left-0 flex items-center gap-3 px-3 py-2 text-xs text-faint">
          <button
            type="button"
            onClick={newRow}
            className="flex items-center gap-1.5 rounded px-1.5 py-1 text-muted-foreground transition-colors hover:bg-white/[0.04] hover:text-foreground"
          >
            <Plus className="size-3.5" /> New row
          </button>
          <span className="tabular-nums">
            {rows.length} {rows.length === 1 ? "row" : "rows"}
            {sort &&
              ` · sorted by ${COLS.find((c) => c.key === sort.key)?.label.toLowerCase()} (${sort.dir})`}
          </span>
        </div>
      </div>
    </div>
  );
}

function Row({
  task,
  people,
  index,
  activeCol,
  editing,
  wrapped,
  projects,
  onActivate,
  onStartEdit,
  onFinish,
  onPatch,
  onDelete,
}: {
  task: Task;
  people: Person[];
  index: number;
  activeCol: number | null;
  editing: { seed: string | null } | null;
  wrapped: ColKey[];
  projects: Project[];
  onActivate: (col: number) => void;
  onStartEdit: (col: number, seed: string | null) => void;
  onFinish: (
    col: number,
    save: boolean,
    value: string,
    step?: [number, number],
  ) => void;
  onPatch: (id: string, patch: Partial<TaskPayload>) => void;
  onDelete: (task: Task) => void;
}) {
  return (
    <div
      role="row"
      className="group/row grid animate-in fade-in-0 slide-in-from-top-1 duration-200 hover:bg-white/[0.012]"
      style={{ gridTemplateColumns: TEMPLATE }}
    >
      <div
        role="rowheader"
        className="relative flex min-h-8 items-center justify-center self-stretch border-r border-b border-border text-[11px] text-faint tabular-nums"
      >
        {index + 1}
        <button
          type="button"
          aria-label={`Delete “${task.title}”`}
          onClick={() => onDelete(task)}
          className="absolute inset-0 hidden place-items-center bg-surface-3 text-muted-foreground group-hover/row:grid hover:text-[#f07590] focus-visible:grid"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>

      {COLS.map((col, ci) => {
        const isActive = activeCol === ci;
        const wrap = wrapped.includes(col.key);
        const common = {
          role: "gridcell" as const,
          "data-cell": `${task.id}:${ci}`,
          "aria-selected": isActive,
          onFocusCapture: () => onActivate(ci),
          onMouseDown: () => onActivate(ci),
          className: cn(
            "relative flex min-w-0 items-center border-r border-b border-border px-2 text-[13px]",
            "min-h-8",
            wrap && "py-1.5",
            isActive && "z-[1] shadow-[inset_0_0_0_1.5px_#5e6ad2]",
          ),
        };

        if (col.kind === "text") {
          const isEditing = !!editing && activeCol === ci;
          const value = String(task[col.key] ?? "");
          return (
            <div key={col.key} {...common}>
              {isEditing ? (
                <TextEditor
                  initial={value}
                  seed={editing?.seed ?? null}
                  onDone={(save, v, step) => onFinish(ci, save, v, step)}
                />
              ) : (
                <div
                  data-focus
                  tabIndex={isActive ? 0 : -1}
                  onDoubleClick={() => onStartEdit(ci, null)}
                  className={cn(
                    "flex h-full w-full min-w-0 items-center outline-none",
                    !wrap && "truncate",
                    col.key === "title"
                      ? "text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {value ? (
                    <span
                      className={cn(
                        wrap
                          ? "min-w-0 break-words whitespace-pre-wrap"
                          : "truncate",
                        col.key === "title" &&
                          task.status === "done" &&
                          "text-muted-foreground line-through decoration-faint",
                      )}
                    >
                      {value}
                    </span>
                  ) : (
                    <span className="text-faint">{col.placeholder}</span>
                  )}
                </div>
              )}
            </div>
          );
        }

        if (col.kind === "status") {
          return (
            <div key={col.key} {...common}>
              <label className="relative flex h-full w-full items-center gap-2">
                <StatusIcon status={task.status} />
                <span className="truncate">
                  {STATUS_META[task.status].label}
                </span>
                <select
                  data-focus
                  aria-label="Status"
                  value={task.status}
                  onChange={(e) =>
                    onPatch(task.id, { status: e.target.value as Status })
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        }

        if (col.kind === "priority") {
          return (
            <div key={col.key} {...common}>
              <label className="relative flex h-full w-full items-center gap-2">
                <PriorityIcon priority={task.priority} />
                <span className="truncate">
                  {PRIORITY_META[task.priority].label}
                </span>
                <select
                  data-focus
                  aria-label="Priority"
                  value={task.priority}
                  onChange={(e) =>
                    onPatch(task.id, { priority: e.target.value as Priority })
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        }

        if (col.kind === "project") {
          const project = projects.find((p) => p.id === task.projectId);
          return (
            <div key={col.key} {...common}>
              <label className="relative flex h-full w-full items-center gap-2">
                {project ? (
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-[3px]",
                      COLOR_META[project.color].dot,
                    )}
                    aria-hidden
                  />
                ) : (
                  <span
                    className="size-2 shrink-0 rounded-[3px] border border-faint"
                    aria-hidden
                  />
                )}
                <span className={cn("truncate", !project && "text-faint")}>
                  {project?.name ?? "No project"}
                </span>
                <select
                  data-focus
                  aria-label="Project"
                  value={task.projectId ?? ""}
                  onChange={(e) =>
                    onPatch(task.id, { projectId: e.target.value || null })
                  }
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  <option value="">No project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        }

        if (col.kind === "assignee") {
          const person = people.find((p) => p.id === task.assigneeId);
          return (
            <div key={col.key} {...common}>
              <label className="relative flex h-full w-full items-center">
                <AssigneeChip name={person?.name ?? null} className="w-full" />
                <select
                  data-focus
                  aria-label="Assignee"
                  value={task.assigneeId ?? ""}
                  onChange={(e) => onPatch(task.id, { assigneeId: e.target.value || null })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                >
                  <option value="">Unassigned</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          );
        }

        // date
        const overdue =
          task.dueDate &&
          task.status !== "done" &&
          task.dueDate < new Date().toLocaleDateString("en-CA");
        return (
          <div key={col.key} {...common}>
            <input
              data-focus
              type="date"
              aria-label="Due date"
              value={task.dueDate ?? ""}
              onChange={(e) =>
                onPatch(task.id, { dueDate: e.target.value || null })
              }
              className={cn(
                "h-full w-full min-w-0 bg-transparent text-[13px] tabular-nums outline-none",
                overdue
                  ? "text-[#f07590]"
                  : task.dueDate
                    ? "text-foreground"
                    : "text-faint",
              )}
              title={task.dueDate ? formatDue(task.dueDate) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

/** Inline text editor for a cell. Enter saves and moves down, Tab saves and moves right, Escape cancels. */
function TextEditor({
  initial,
  seed,
  onDone,
}: {
  initial: string;
  seed: string | null;
  onDone: (save: boolean, value: string, step?: [number, number]) => void;
}) {
  const [draft, setDraft] = useState(seed ?? initial);
  const doneRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (seed === null) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [seed]);

  const finish = (save: boolean, step?: [number, number]) => {
    if (doneRef.current) return; // Enter/Escape already finished it; blur must not save again
    doneRef.current = true;
    onDone(save, draft, step);
  };

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true, [1, 0]);
        } else if (e.key === "Tab") {
          e.preventDefault();
          finish(true, [0, e.shiftKey ? -1 : 1]);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      aria-label="Edit cell"
      className="h-full w-full min-w-0 rounded-[3px] bg-surface-3 px-1.5 text-[13px] text-foreground outline-none ring-2 ring-primary"
    />
  );
}
