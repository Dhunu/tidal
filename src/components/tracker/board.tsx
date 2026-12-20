"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Eye,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import {
  STATUSES,
  type Project,
  type Status,
  type Task,
} from "@/lib/model";
import { COLOR_META, STATUS_META, formatDue, isOverdue } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { PriorityIcon, StatusIcon } from "./icons";
import { PAGE_SIZE, sortTasks } from "./list-view";
import { type Person } from "./assignee";

type Props = {
  tasks: Task[];
  projects: Project[];
  people: Person[];
  loading: boolean;
  onOpen: (task: Task) => void;
  onMove: (task: Task, status: Status) => void;
  onMoveMany: (tasks: Task[], status: Status) => void;
  /** A drop at `index` in `status`; `siblings` are the other visible cards there, in board order. */
  onPlace: (task: Task, status: Status, index: number, siblings: Task[]) => void;
  onToggle: (task: Task) => void;
  onAddIn: (status: Status) => void;
};

const EASE = [0.22, 1, 0.36, 1] as const;

/** Column width and gap. The columns sit in one row; the row scrolls sideways when they don't fit. */
const COL_W = 272;
const GAP = 8;
const PAD = 12;
const RAIL_W = 224;

// Saved in this browser only.
const HIDDEN_KEY = "tracker.board.collapsed";
const ADAPT_KEY = "tracker.board.adaptive";
const MOVES_KEY = "tracker.board.moves";
const KEYS_KEY = "tracker.board.keyUses";
/** After this many number-key moves, the column headers show their key numbers. */
const KEY_HINT_AFTER = 3;

type Hidden = Partial<Record<Status, boolean>>;

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the board still works, it just won't remember.
  }
}

/** The status cards most often go to from `from`, once that move has happened at least twice. */
function usualNext(from: Status): Status | null {
  const moves = load<Record<string, number>>(MOVES_KEY, {});
  let best: Status | null = null;
  let bestCount = 1;
  for (const [key, count] of Object.entries(moves)) {
    const [f, t] = key.split(">");
    if (f === from && count > bestCount) {
      best = t as Status;
      bestCount = count;
    }
  }
  return best;
}

/** Key for a status: 1-9, then 0 for the tenth. */
const keyLabel = (status: Status) => {
  const i = STATUSES.indexOf(status);
  return i < 9 ? String(i + 1) : i === 9 ? "0" : "";
};

/** Touch screens can't drag reliably, so their move controls stay visible. */
const subscribeCoarse = (onChange: () => void) => {
  const mq = matchMedia("(pointer: coarse)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};

/** A bordered metadata chip on a card, as in the reference board. */
const chip =
  "flex h-5 min-w-0 shrink-0 items-center gap-1 rounded-md border border-border px-1.5 text-[11px] text-muted-foreground";

const chromeBtn =
  "h-6 rounded-md px-2 text-[12px] text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground";

export function Board({
  tasks,
  projects,
  people,
  loading,
  onOpen,
  onMove,
  onMoveMany,
  onPlace,
  onToggle,
  onAddIn,
}: Props) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [showAllCols, setShowAllCols] = useState<Partial<Record<Status, boolean>>>({});
  const [overStatus, setOverStatus] = useState<Status | null>(null);
  /** The line on the board: the card is dropped before the card at `index` in `status`. */
  const [slot, setSlot] = useState<{ status: Status; index: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [landedId, setLandedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Hidden>(() => load(HIDDEN_KEY, {}));
  const [adaptive, setAdaptive] = useState<boolean>(() =>
    load(ADAPT_KEY, true),
  );
  const [keyUses, setKeyUses] = useState<number>(() => load(KEYS_KEY, 0));
  const [, setMovesVersion] = useState(0);
  const [width, setWidth] = useState(0);
  const coarse = useSyncExternalStore(
    subscribeCoarse,
    () => matchMedia("(pointer: coarse)").matches,
    () => false,
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => save(HIDDEN_KEY, hidden), [hidden]);
  useEffect(() => save(ADAPT_KEY, adaptive), [adaptive]);
  useEffect(() => save(KEYS_KEY, keyUses), [keyUses]);

  useEffect(() => {
    if (!landedId) return;
    const t = setTimeout(() => setLandedId(null), 900);
    return () => clearTimeout(t);
  }, [landedId]);

  // Measure the space the columns must fit in; the adaptive rules react to it.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  const selectedTasks = tasks.filter((t) => selected.has(t.id));

  const recordMove = (from: Status, to: Status) => {
    const moves = load<Record<string, number>>(MOVES_KEY, {});
    const key = `${from}>${to}`;
    moves[key] = (moves[key] ?? 0) + 1;
    save(MOVES_KEY, moves);
    setMovesVersion((n) => n + 1);
  };

  const move = (task: Task, status: Status) => {
    if (task.status === status) return;
    recordMove(task.status, status);
    onMove(task, status);
  };

  const moveMany = (list: Task[], status: Status) => {
    list.forEach((t) => t.status !== status && recordMove(t.status, status));
    onMoveMany(list, status);
  };

  // Number keys move the selected cards (or the focused card); 0 is the tenth state. Esc clears the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el?.closest("input, textarea, select, [contenteditable='true']") ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      if (e.key === "Escape") {
        setSelected(new Set());
        return;
      }
      const n = e.key === "0" ? 10 : Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > STATUSES.length) return;
      const focused = tasks.find((t) => t.id === focusedId);
      const targets = selectedTasks.length
        ? selectedTasks
        : focused
          ? [focused]
          : [];
      if (!targets.length) return;
      e.preventDefault();
      const status = STATUSES[n - 1];
      if (targets.length === 1) move(targets[0], status);
      else moveMany(targets, status);
      setSelected(new Set());
      setKeyUses((k) => k + 1);
      setAnnounce(
        `Moved ${targets.length} ${targets.length === 1 ? "task" : "tasks"} to ${STATUS_META[status].label}`,
      );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (loading) {
    return (
      <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4">
        {STATUSES.map((s, i) => (
          <motion.div
            key={s}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0.4, 0.8, 0.4] }}
            transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.1 }}
            className="h-80 rounded-lg bg-surface"
          />
        ))}
      </div>
    );
  }

  const countOf = (s: Status) => tasks.filter((t) => t.status === s).length;

  // Adaptive rule: when the screen can't fit every column, empty columns move to the rail first, from the right.
  // The user's own hide choices are never changed by this.
  const autoHidden = new Set<Status>();
  if (adaptive && width > 0) {
    const candidates = STATUSES.filter((s) => !hidden[s]);
    const capacity = Math.max(
      1,
      Math.floor((width - 2 * PAD + GAP) / (COL_W + GAP)),
    );
    let excess = candidates.length - capacity;
    for (let i = candidates.length - 1; i >= 0 && excess > 0; i--) {
      if (countOf(candidates[i]) === 0) {
        autoHidden.add(candidates[i]);
        excess--;
      }
    }
  }
  const isHidden = (s: Status) => !!hidden[s] || autoHidden.has(s);
  const visible = STATUSES.filter((s) => !isHidden(s));
  const railStatuses = STATUSES.filter(isHidden);

  const hide = (s: Status) => setHidden((h) => ({ ...h, [s]: true }));
  const show = (s: Status) => setHidden((h) => ({ ...h, [s]: false }));
  const hideEmpty = () =>
    setHidden(
      Object.fromEntries(
        STATUSES.filter((s) => countOf(s) === 0).map((s) => [s, true]),
      ),
    );
  const showAll = () => setHidden({});

  const projectById = new Map(projects.map((p) => [p.id, p]));
  const personNameById = new Map(people.map((p) => [p.id, p.name]));
  const dragged = tasks.find((t) => t.id === dragId);

  const endDrag = () => {
    setDragId(null);
    setOverStatus(null);
    setSlot(null);
  };

  const drop = (e: DragEvent, status: Status, fallback: number) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragId;
    const task = tasks.find((t) => t.id === id);
    const index = slot?.status === status ? slot.index : fallback;
    endDrag();
    if (!task) return;
    const siblings = sortTasks(status, tasks.filter((t) => t.status === status && t.id !== task.id));
    const ownIndex = sortTasks(status, tasks.filter((t) => t.status === status)).findIndex((t) => t.id === task.id);
    if (task.status === status && index === ownIndex) return;
    onPlace(task, status, index, siblings);
    setLandedId(task.id);
    setAnnounce(
      task.status === status
        ? `Moved "${task.title}" to position ${index + 1} in ${STATUS_META[status].label}`
        : `Moved "${task.title}" to ${STATUS_META[status].label}`,
    );
  };

  // Over a card: the top half drops above it, the bottom half below. Stops here so the column does not take it.
  const cardOver = (e: DragEvent<HTMLElement>, status: Status, index: number) => {
    if (!dragId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    const r = e.currentTarget.getBoundingClientRect();
    const at = e.clientY < r.top + r.height / 2 ? index : index + 1;
    if (overStatus !== status) setOverStatus(status);
    setSlot((prev) => (prev?.status === status && prev.index === at ? prev : { status, index: at }));
  };

  // Dragging near the left or right edge of the row scrolls it, so far columns can be reached.
  const edgeScroll = (e: DragEvent) => {
    const el = scrollRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const edge = 64;
    if (e.clientX > r.right - edge) el.scrollLeft += 16;
    else if (e.clientX < r.left + edge) el.scrollLeft -= 16;
  };

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // `fallback` is where a drop lands when no card set the line: the end of a column, or the top of a rail row.
  const dropTarget = (status: Status, fallback: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (overStatus !== status) setOverStatus(status);
      setSlot((prev) => (prev?.status === status ? prev : { status, index: fallback }));
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setOverStatus(null);
        setSlot(null);
      }
    },
    onDrop: (e: DragEvent) => drop(e, status, fallback),
  });

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>

      <div className="flex flex-wrap items-center justify-end gap-1.5 px-3 pt-2">
        <button type="button" onClick={hideEmpty} className={chromeBtn}>
          Hide empty
        </button>
        <button type="button" onClick={showAll} className={chromeBtn}>
          Show all
        </button>
        <button
          type="button"
          aria-pressed={adaptive}
          title="Fits the columns to the screen and moves empty ones to the rail. Also shows your usual next move on each card."
          onClick={() => setAdaptive((a) => !a)}
          className={cn(
            "flex items-center gap-1 transition-colors",
            chromeBtn,
            adaptive ? "text-primary" : "text-muted-foreground",
          )}
        >
          <Sparkles className="size-3" aria-hidden />
          Adaptive {adaptive ? "on" : "off"}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-stretch">
        <div
          ref={scrollRef}
          onDragOver={edgeScroll}
          className="flex min-h-0 min-w-0 flex-1 items-stretch gap-2 overflow-x-auto overflow-y-hidden p-3"
        >
          {visible.map((status, colIndex) => {
            // The dragged card leaves its column while it is dragged, as on the Mac board.
            const column = sortTasks(
              status,
              tasks.filter((t) => t.status === status && t.id !== dragId),
            );
            // Large columns render a page at a time; the rest are one click away.
            const shown = showAllCols[status] ? column : column.slice(0, PAGE_SIZE);
            const label = STATUS_META[status].label;
            const isOver =
              overStatus === status &&
              dragged !== undefined &&
              dragged.status !== status;
            const suggested = usualNext(status);
            return (
              <motion.section
                key={status}
                aria-label={label}
                style={{ width: COL_W }}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.3,
                  delay: colIndex * 0.04,
                  ease: EASE,
                }}
                {...dropTarget(status, column.length)}
                className={cn(
                  "flex min-h-0 shrink-0 flex-col rounded-xl border p-1.5 transition-[background-color,border-color,box-shadow] duration-200",
                  isOver
                    ? "border-primary bg-primary/10 ring-3 ring-primary/20"
                    : "border-transparent bg-white/[0.03]",
                )}
              >
                <header className="group/head flex h-8 min-w-0 items-center gap-1.5 px-1.5">
                  <StatusIcon status={status} />
                  <h2 className="min-w-0 truncate text-[14px] font-medium">
                    {label}
                  </h2>
                  <AnimatePresence initial={false}>
                    <motion.span
                      key={column.length}
                      initial={{ y: -6, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: 6, opacity: 0 }}
                      transition={{ duration: 0.16 }}
                      className="inline-block text-[12px] tabular-nums text-faint"
                    >
                      {column.length}
                    </motion.span>
                  </AnimatePresence>
                  {keyUses >= KEY_HINT_AFTER && (
                    <kbd className="rounded border border-border px-1 text-[10px] text-faint">
                      {keyLabel(status)}
                    </kbd>
                  )}
                  <div className="ml-auto flex items-center opacity-0 transition-opacity group-hover/head:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      aria-label={`Hide ${label} column`}
                      title="Move this column to the rail on the right"
                      onClick={() => hide(status)}
                      className="grid size-5 shrink-0 place-items-center rounded text-faint hover:bg-white/5 hover:text-foreground"
                    >
                      <ChevronsRight className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Add task to ${label}`}
                      onClick={() => onAddIn(status)}
                      className="grid size-5 shrink-0 place-items-center rounded text-faint hover:bg-white/5 hover:text-foreground"
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                </header>

                <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pt-0.5">
                  <AnimatePresence initial={false}>
                    {shown.map((task, idx) => (
                      <Card
                        key={task.id}
                        dropAbove={slot?.status === status && slot.index === idx}
                        dropBelow={
                          idx === column.length - 1 &&
                          slot?.status === status &&
                          slot.index === column.length
                        }
                        onSlotOver={(e) => cardOver(e, status, idx)}
                        task={task}
                        project={
                          task.projectId
                            ? projectById.get(task.projectId)
                            : undefined
                        }
                        assigneeName={task.assigneeId ? (personNameById.get(task.assigneeId) ?? null) : null}
                        selected={selected.has(task.id)}
                        landed={landedId === task.id}
                        suggested={suggested}
                        alwaysShowMoves={coarse}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", task.id);
                          e.dataTransfer.effectAllowed = "move";
                          setDragId(task.id);
                        }}
                        onDragEnd={endDrag}
                        onFocusCard={() => setFocusedId(task.id)}
                        onToggleSelect={() => toggleSelect(task.id)}
                        onOpen={onOpen}
                        onMove={move}
                        onToggle={onToggle}
                      />
                    ))}
                  </AnimatePresence>

                  <AnimatePresence initial={false}>
                    {isOver && (
                      <motion.li
                        key="drop-slot"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 44 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.18, ease: EASE }}
                        className="grid place-items-center overflow-hidden rounded-md border border-dashed border-primary/70 text-[12px] text-primary"
                      >
                        Drop to move to {label}
                      </motion.li>
                    )}
                  </AnimatePresence>
                  {column.length > PAGE_SIZE && !showAllCols[status] && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setShowAllCols((c) => ({ ...c, [status]: true }))}
                        className="w-full rounded-md border border-border px-2 py-1.5 text-[12px] text-muted-foreground hover:text-foreground"
                      >
                        Show all {column.length} in {label}
                      </button>
                    </li>
                  )}
                </ul>
              </motion.section>
            );
          })}
        </div>

        {/* Linear-style rail: hidden columns stay on screen at the right edge and can be dropped on. Outside the scroller, so it never scrolls away. */}
        <AnimatePresence initial={false}>
          {railStatuses.length > 0 && (
            <motion.aside
              key="rail"
              aria-label="Hidden columns"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: RAIL_W, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE }}
              className="flex shrink-0 flex-col gap-1.5 overflow-x-hidden overflow-y-auto border-l border-border bg-surface/40 p-2"
            >
              <p className="px-1 pt-1 text-[11px] tracking-wide text-faint uppercase">
                Hidden · drop here
              </p>
              {railStatuses.map((s) => {
                const label = STATUS_META[s].label;
                const active = !!dragId && overStatus === s;
                return (
                  <motion.div
                    key={s}
                    layout
                    {...dropTarget(s, 0)}
                    className={cn(
                      "rounded-md border transition-[background-color,border-color,box-shadow] duration-200",
                      active
                        ? "border-primary bg-primary/10 ring-2 ring-primary/20"
                        : "border-border bg-surface-2",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => show(s)}
                      aria-label={`Show ${label} column`}
                      className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-white/5"
                    >
                      <StatusIcon status={s} className="size-3.5" />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <span className="text-[12px] text-faint tabular-nums">
                        {countOf(s)}
                      </span>
                      <Eye className="size-3.5 text-faint" aria-hidden />
                    </button>
                    <AnimatePresence initial={false}>
                      {dragId && (
                        <motion.div
                          key="hint"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 28, opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: EASE }}
                          className="grid place-items-center overflow-hidden border-t border-dashed border-primary/50 text-[11px] text-primary"
                        >
                          Drop to move here
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {selectedTasks.length > 0 && (
          <motion.div
            key="bulk-bar"
            role="toolbar"
            aria-label="Move selected tasks"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1.5 rounded-xl border border-border-strong bg-surface-3 p-1.5 shadow-lg"
          >
            <span className="px-2 text-[12px] text-muted-foreground tabular-nums">
              {selectedTasks.length} selected
            </span>
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  moveMany(selectedTasks, s);
                  setSelected(new Set());
                  setAnnounce(
                    `Moved ${selectedTasks.length} tasks to ${STATUS_META[s].label}`,
                  );
                }}
                className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-foreground transition-colors hover:bg-white/5"
              >
                <StatusIcon status={s} className="size-3" />
                {STATUS_META[s].label}
                <kbd className="ml-0.5 rounded border border-border px-1 text-[10px] text-faint">
                  {keyLabel(s)}
                </kbd>
              </button>
            ))}
            <button
              type="button"
              aria-label="Clear selection"
              onClick={() => setSelected(new Set())}
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The line that shows where a dragged card will land. Sits in the gap between cards, so nothing moves. */
function DropLine({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-primary shadow-[0_0_8px_var(--primary)]",
        className,
      )}
    />
  );
}

function Card({
  task,
  project,
  assigneeName,
  selected,
  landed,
  suggested,
  alwaysShowMoves,
  onDragStart,
  onDragEnd,
  onFocusCard,
  onToggleSelect,
  onOpen,
  onMove,
  onToggle,
  dropAbove,
  dropBelow,
  onSlotOver,
}: {
  task: Task;
  dropAbove: boolean;
  dropBelow: boolean;
  onSlotOver: (e: DragEvent<HTMLLIElement>) => void;
  project?: Project;
  assigneeName: string | null;
  selected: boolean;
  landed: boolean;
  suggested: Status | null;
  alwaysShowMoves: boolean;
  onDragStart: (e: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onFocusCard: () => void;
  onToggleSelect: () => void;
  onOpen: (task: Task) => void;
  onMove: (task: Task, status: Status) => void;
  onToggle: (task: Task) => void;
}) {
  const done = task.status === "done";
  const overdue = isOverdue(task);
  const idx = STATUSES.indexOf(task.status);
  const showSuggestion = suggested !== null && suggested !== task.status;

  const openOrSelect = (e: MouseEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) onToggleSelect();
    else onOpen(task);
  };

  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{
        opacity: 1,
        y: 0,
        boxShadow: landed
          ? "0 0 0 2px rgba(94,106,210,0.75), 0 0 18px rgba(94,106,210,0.35)"
          : "0 0 0 0px rgba(94,106,210,0)",
      }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{
        boxShadow: { duration: 0.5, ease: EASE },
        default: { duration: 0.18, ease: EASE },
      }}
      onFocus={onFocusCard}
      onDragOver={onSlotOver}
      className={cn(
        "group relative min-w-0 rounded-lg border border-border bg-surface-2 p-2.5 shadow-sm transition-[background-color,border-color] duration-150 hover:border-border-strong hover:bg-surface-3",
        selected && "border-primary bg-primary/10 hover:bg-primary/10",
      )}
    >
      {dropAbove && <DropLine className="-top-1.5" />}
      {dropBelow && <DropLine className="-bottom-1.5" />}
      <div
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        className="cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-start gap-1.5">
          <button
            type="button"
            aria-label={
              selected ? `Deselect "${task.title}"` : `Select "${task.title}"`
            }
            aria-pressed={selected}
            onClick={onToggleSelect}
            className={cn(
              "mt-px grid size-4 shrink-0 place-items-center rounded border transition-[opacity,background-color,border-color] duration-150",
              selected
                ? "border-primary bg-primary text-primary-foreground opacity-100"
                : "border-border-strong opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            {selected && <Check className="size-3" aria-hidden />}
          </button>
          <button
            type="button"
            aria-label={
              done ? `Reopen "${task.title}"` : `Complete "${task.title}"`
            }
            onClick={() => onToggle(task)}
            className="mt-px grid size-4 shrink-0 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95"
          >
            <StatusIcon status={task.status} className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={openOrSelect}
            className="min-w-0 flex-1 pr-10 text-left"
          >
            <p
              className={cn(
                "text-[13px] leading-snug",
                done
                  ? "text-muted-foreground line-through decoration-faint"
                  : "text-foreground",
              )}
            >
              {task.title}
            </p>
          </button>
        </div>

        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 pl-[3.25rem] text-[11px] text-muted-foreground">
          <span className={chip} title={`Priority: ${task.priority}`}>
            <PriorityIcon priority={task.priority} className="size-3" />
          </span>
          {project && (
            <span className={chip} title={project.name}>
              <span
                className={cn("size-1.5 shrink-0 rounded-[2px]", COLOR_META[project.color].dot)}
                aria-hidden
              />
              <span className="truncate">{project.name}</span>
            </span>
          )}
          {task.dueDate && (
            <span
              className={cn(chip, "tabular-nums", overdue && "text-[#f07590]")}
            >
              {formatDue(task.dueDate)}
            </span>
          )}
          {assigneeName && (
            <span
              className="ml-auto grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-[9px] font-medium text-foreground"
              title={assigneeName}
              aria-label={`Assigned to ${assigneeName}`}
            >
              {assigneeName.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("")}
            </span>
          )}
        </div>
      </div>

      <div
        className={cn(
          "absolute top-1.5 right-1.5 flex items-center rounded-md border border-border-strong bg-surface-3 p-0.5 shadow-sm transition-opacity",
          alwaysShowMoves
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
        )}
      >
        <button
          type="button"
          aria-label="Move to previous column"
          disabled={idx === 0}
          onClick={() => onMove(task, STATUSES[idx - 1])}
          className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-white/5 hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronLeft className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move to next column"
          disabled={idx === STATUSES.length - 1}
          onClick={() => onMove(task, STATUSES[idx + 1])}
          className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-white/5 hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
        >
          <ChevronRight className="size-3.5" />
        </button>
        {showSuggestion && (
          <button
            type="button"
            aria-label={`Move to ${STATUS_META[suggested].label}, your usual next step`}
            title={`Usual next step: ${STATUS_META[suggested].label}`}
            onClick={() => onMove(task, suggested)}
            className="ml-0.5 flex h-5 items-center gap-0.5 rounded px-1 text-[10px] text-primary hover:bg-primary/10"
          >
            <ArrowRight className="size-3" aria-hidden />
            {STATUS_META[suggested].label}
          </button>
        )}
      </div>
    </motion.li>
  );
}
