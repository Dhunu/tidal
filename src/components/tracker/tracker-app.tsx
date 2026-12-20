"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createClient, type PubSubClient } from "@ably/pubsub-device";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  LayoutGrid,
  List,
  Plus,
  Search,
  Table2,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  type Color,
  type Project,
  PRIORITIES,
  STATUSES,
  type Priority,
  type Status,
  type Tag,
  type Task,
  type Me,
  type Workspace,
  type TaskPayload,
  type TrackerState,
} from "@/lib/model";
import {
  COLOR_META,
  PRIORITY_META,
  STATUS_META,
  api,
  errorMessage,
  isToday,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { useUrlFilters } from "./url-filters";
import { hasPermission } from "@/lib/permissions";
import { ArchiveWorkspaceDialog } from "./archive-workspace-dialog";
import { Board } from "./board";
import { positionBetween } from "@/lib/board-order";
import { CommandPalette, type PaletteAction } from "./command-palette";
import { NextSteps, SetupGuide } from "./setup-guide";
import { ListView } from "./list-view";
import { ProjectDialog } from "./project-dialog";
import { MultiFilter } from "./multi-filter";
import { PeriodSettingsDialog } from "./period-settings-dialog";
import {
  nextPeriod,
  parsePeriodScope,
  periodForDate,
  periodScope,
  periodsAround,
  shiftRange,
  todayIso,
  type CustomPeriod,
} from "@/lib/periods";
import { SheetView } from "./sheet-view";
import { Sidebar } from "./sidebar";
import {
  SettingsPage,
  isSettingsSection,
  type SettingsSection,
} from "./settings-page";
import { TaskDialog } from "./task-dialog";

type View = "list" | "board" | "sheet";

/** One status change per card, with the status it had before. A batch is what one user action did. */
type Change = { id: string; status: Status; completedAt: string | null; position?: number };
type Batch = { at: number; label: string; changes: Change[] };
const HISTORY_LIMIT = 50;
const UNDO_TOAST_MS = 6000;

const VIEW_KEY = "tracker.view";
const VIEWS: View[] = ["list", "board", "sheet"];
const VIEW_EVENT = "tracker-view-change";
const SIDEBAR_KEY = "tracker.sidebar-collapsed";
const SIDEBAR_EVENT = "tracker-sidebar-change";
function subscribeSidebar(onChange: () => void) {
  window.addEventListener(SIDEBAR_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SIDEBAR_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "1";
  } catch {
    return false; // storage unavailable: the sidebar stays open
  }
}
function readView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY) as View | null;
    return saved && VIEWS.includes(saved) ? saved : "list";
  } catch {
    return "list"; // storage unavailable: keep the default view
  }
}
function subscribeView(onChange: () => void) {
  window.addEventListener(VIEW_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(VIEW_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** What the URL shows. One shell for every page, so the sidebar stays mounted when the URL changes. */
type Route = {
  page: "board" | "settings" | "task";
  scope: string;
  taskId: string;
  section: SettingsSection;
};
export function routeOf(pathname: string): Route {
  const [first, second, third] = pathname.split("/").filter(Boolean);
  const base = {
    scope: "all",
    taskId: "",
    section: "profile" as SettingsSection,
  };
  // /team and /profile are the old addresses of two settings sections.
  if (first === "settings" || first === "team" || first === "profile") {
    const section = first === "settings" ? second : first;
    return {
      ...base,
      page: "settings",
      section: isSettingsSection(section) ? section : "profile",
    };
  }
  if (first === "tasks" && second)
    return { ...base, page: "task", taskId: second };
  if (first === "today") return { ...base, page: "board", scope: "today" };
  if (first === "periods" && second && third) {
    return {
      ...base,
      page: "board",
      scope: periodScope(second, decodeURIComponent(third)),
    };
  }
  return { ...base, page: "board" };
}
/** The address for a view: all issues, today, or one period of one workspace. */
export function scopeHref(scope: string): string {
  if (scope === "all") return "/";
  if (scope === "today") return "/today";
  const period = parsePeriodScope(scope);
  if (period)
    return `/periods/${period.workspaceId}/${encodeURIComponent(period.periodId)}`;
  return "/";
}

export function TrackerApp() {
  const [data, setData] = useState<TrackerState | null>(null);
  // Toolbar filters. Each group is an empty list for "all"; within a group a ticket needs one of the ticked values.
  const [statusFilter, setStatusFilter] = useState<Status[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<Priority[]>([]);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [assigneeFilter, setAssigneeFilter] = useState<string[]>([]); // person ids, or "none" for unassigned
  const [projectFilter, setProjectFilter] = useState<string[]>([]); // project ids, or "none" for tickets with no project
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const router = useRouter();
  const route = routeOf(usePathname());
  const { page, taskId, section } = route;
  // The project scope lives in the URL, so a refresh keeps the view. Sidebar and toolbar both navigate.
  const filter = route.scope;
  const setFilter = useCallback(
    (next: string) => router.push(scopeHref(next)),
    [router],
  );
  // Tickets open as a dialog over the board. Opened from inside the app, closing goes back; opened by a link, it goes to the board.
  const openedFromApp = useRef(false);
  const openTask = useCallback(
    (task: { id: string }) => {
      openedFromApp.current = true;
      router.push(`/tasks/${task.id}`);
    },
    [router],
  );
  const [query, setQuery] = useState("");
  useUrlFilters(
    {
      q: query,
      status: statusFilter,
      priority: priorityFilter,
      tag: tagFilter,
      assignee: assigneeFilter,
      project: projectFilter,
    },
    (read) => {
      const list = (key: string) => read(key).split(",").filter(Boolean);
      setQuery(read("q"));
      setStatusFilter(list("status") as Status[]);
      setPriorityFilter(list("priority") as Priority[]);
      setTagFilter(list("tag"));
      setAssigneeFilter(list("assignee"));
      setProjectFilter(list("project"));
    },
  );
  // The collapsed sidebar is remembered per browser.
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    readSidebarCollapsed,
    () => false,
  );
  function toggleSidebar() {
    try {
      localStorage.setItem(SIDEBAR_KEY, readSidebarCollapsed() ? "0" : "1");
    } catch {
      // storage unavailable: the change lasts until reload
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }
  // The saved view lives in localStorage; the server render uses "list" and the client reads the saved one.
  const view = useSyncExternalStore(
    subscribeView,
    readView,
    () => "list" as View,
  );

  function chooseView(next: View) {
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* storage unavailable: the view still changes for this session */
    }
    window.dispatchEvent(new Event(VIEW_EVENT));
  }
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
    done: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [taskDialog, setTaskDialog] = useState<{
    open: boolean;
    task: Task | null;
    status: Status;
  }>({
    open: false,
    task: null,
    status: "todo",
  });
  const [projectDialog, setProjectDialog] = useState<{
    open: boolean;
    project: Project | null;
    workspaceId: string | null;
  }>({
    open: false,
    project: null,
    workspaceId: null,
  });
  const [archiving, setArchiving] = useState<Workspace | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let live = true;
    api<Me>("/api/me")
      .then((m) => live && setMe(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const searchRef = useRef<HTMLInputElement>(null);
  const quickAddRef = useRef<HTMLInputElement>(null);
  // Undo history lives in a ref so the keyboard shortcut always sees the latest batches; the state drives the toast.
  const historyRef = useRef<Batch[]>([]);
  const [toast, setToast] = useState<Batch | null>(null);

  const load = async () => {
    try {
      setData(await api<TrackerState>("/api/state"));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // Live updates: any change in the organisation reloads this board. Off when the server has no Ably key.
  useEffect(() => {
    let realtime: PubSubClient | null = null;
    let live = true;
    fetch("/api/realtime")
      .then((r) => (r.ok ? r.json() : null))
      .then((config: { channel: string } | null) => {
        if (!config || !live) return;
        realtime = createClient({
          authCallback: (_params, callback) => {
            fetch("/api/realtime")
              .then((r) => r.json())
              .then(({ tokenRequest }) => callback(null, tokenRequest))
              .catch((e: Error) => callback(e.message, null));
          },
        });
        realtime.channels.get(config.channel).subscribe(() => {
          api<TrackerState>("/api/state")
            .then((d) => live && setData(d))
            .catch(() => undefined);
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      realtime?.close();
    };
  }, []);

  // Initial fetch: state is set only in the promise callbacks, not synchronously in the effect.
  useEffect(() => {
    let live = true;
    api<TrackerState>("/api/state")
      .then((d) => live && setData(d))
      .catch((e: unknown) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);

  // Run a write, surface any error, then re-sync from the server.
  const write = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
    await load();
  };

  const setTaskLocal = (id: string, patch: Partial<Task>) =>
    setData(
      (d) =>
        d && {
          ...d,
          tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        },
    );

  const record = (label: string, changes: Change[]) => {
    if (!changes.length) return;
    const batch: Batch = { at: Date.now(), label, changes };
    historyRef.current = [
      ...historyRef.current.slice(-(HISTORY_LIMIT - 1)),
      batch,
    ];
    setToast(batch);
  };

  // Any field: optimistic local update, then PATCH and re-sync.
  // Viewers and guests read; every change is refused here as well as on the server, so the board says why.
  const refuseIfReadOnly = (): boolean => {
    if (canEdit) return false;
    setError("Your role can only read tasks.");
    return true;
  };

  const patchTask = (id: string, patch: Partial<TaskPayload>) => {
    if (refuseIfReadOnly()) return;
    const task = data?.tasks.find((t) => t.id === id);
    if (patch.status && task && task.status !== patch.status) {
      record(`"${task.title}" → ${STATUS_META[patch.status].label}`, [
        { id, status: task.status, completedAt: task.completedAt },
      ]);
    }
    const local: Partial<Task> = { ...patch };
    if (patch.status)
      local.completedAt =
        patch.status === "done" ? new Date().toISOString() : null;
    setTaskLocal(id, local);
    void write(() => api(`/api/tasks/${id}`, { method: "PATCH", body: patch }));
  };

  const moveTask = (task: Task, status: Status) =>
    patchTask(task.id, { status });

  // Many cards at once: update every card on screen first, then save them in one batch and re-sync once.
  const moveMany = (list: Task[], status: Status) => {
    const moving = list.filter((t) => t.status !== status);
    if (!moving.length) return;
    record(
      `${moving.length} ${moving.length === 1 ? "task" : "tasks"} → ${STATUS_META[status].label}`,
      moving.map((t) => ({
        id: t.id,
        status: t.status,
        completedAt: t.completedAt,
      })),
    );
    const completedAt = status === "done" ? new Date().toISOString() : null;
    moving.forEach((t) => setTaskLocal(t.id, { status, completedAt }));
    void write(() =>
      Promise.all(
        moving.map((t) =>
          api(`/api/tasks/${t.id}`, { method: "PATCH", body: { status } }),
        ),
      ),
    );
  };

  // A drop at a spot in a column: one save with the new status and position. If the gap between the
  // neighbours is used up, every card in the column gets fresh positions instead. Undo restores both.
  const placeTask = (task: Task, status: Status, index: number, siblings: Task[]) => {
    if (refuseIfReadOnly()) return;
    const { position, renumber } = positionBetween(siblings[index - 1]?.position, siblings[index]?.position);
    const label = task.status === status ? `Reordered "${task.title}"` : `"${task.title}" → ${STATUS_META[status].label}`;
    const now = new Date().toISOString();
    const movedCompletedAt = status === "done" ? (task.completedAt ?? now) : null;
    if (!renumber) {
      record(label, [{ id: task.id, status: task.status, completedAt: task.completedAt, position: task.position }]);
      setTaskLocal(task.id, { status, position, completedAt: movedCompletedAt });
      void write(() => api(`/api/tasks/${task.id}`, { method: "PATCH", body: { status, position } }));
      return;
    }
    const order = [...siblings.slice(0, index), task, ...siblings.slice(index)];
    const moves = order
      .map((t, i) => ({ t, i }))
      .filter(({ t, i }) => t.id === task.id || t.position !== i);
    record(label, moves.map(({ t }) => ({ id: t.id, status: t.status, completedAt: t.completedAt, position: t.position })));
    moves.forEach(({ t, i }) => {
      const body = t.id === task.id ? { status, position: i } : { position: i };
      setTaskLocal(t.id, t.id === task.id ? { status, position: i, completedAt: movedCompletedAt } : { position: i });
      void write(() => api(`/api/tasks/${t.id}`, { method: "PATCH", body }));
    });
  };

  // Put every card in the latest batch back to the status it had before that action.
  const undo = () => {
    const batch = historyRef.current[historyRef.current.length - 1];
    if (!batch) return;
    historyRef.current = historyRef.current.slice(0, -1);
    setToast(null);
    batch.changes.forEach((c) =>
      setTaskLocal(c.id, { status: c.status, completedAt: c.completedAt, ...(c.position === undefined ? {} : { position: c.position }) }),
    );
    void write(() =>
      Promise.all(
        batch.changes.map((c) =>
          api(`/api/tasks/${c.id}`, {
            method: "PATCH",
            body: c.position === undefined ? { status: c.status } : { status: c.status, position: c.position },
          }),
        ),
      ),
    );
  };

  // The toast hides itself after a few seconds; the undo itself stays available through ⌘Z.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), UNDO_TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const typing =
        !!el &&
        (/INPUT|TEXTAREA|SELECT/.test(el.tagName) ||
          el.closest("[contenteditable='true']") !== null);
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z" &&
        !typing
      ) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const createRow = async (): Promise<Task | null> => {
    if (refuseIfReadOnly()) return null;
    try {
      const t = await api<Task>("/api/tasks", {
        method: "POST",
        body: {
          title: "Untitled",
          notes: "",
          projectId: defaultProjectId,
          status: "todo",
          priority: "medium",
          dueDate: null,
        },
      });
      await load();
      return t;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    }
  };

  const toggleTask = (task: Task) =>
    moveTask(task, task.status === "done" ? "todo" : "done");

  const saveTask = async (input: TaskPayload, id?: string) => {
    if (refuseIfReadOnly()) return;
    if (id) await api(`/api/tasks/${id}`, { method: "PATCH", body: input });
    else await api("/api/tasks", { method: "POST", body: input });
    await load();
  };

  const addSubtask = async (parent: Task, title: string) => {
    if (refuseIfReadOnly()) return;
    await api("/api/tasks", {
      method: "POST",
      body: {
        title,
        status: "todo",
        priority: "medium",
        notes: "",
        projectId: parent.projectId,
        dueDate: null,
        startDate: parent.startDate,
        endDate: parent.endDate,
        parentId: parent.id,
      },
    });
    await load();
  };

  const deleteTask = async (id: string) => {
    if (refuseIfReadOnly()) return;
    setData((d) => d && { ...d, tasks: d.tasks.filter((t) => t.id !== id) });
    await api(`/api/tasks/${id}`, { method: "DELETE" });
    await load();
  };

  const saveProject = async (
    input: { name: string; color: Color; workspaceId: string },
    id?: string,
  ) => {
    if (id) await api(`/api/projects/${id}`, { method: "PATCH", body: input });
    else await api("/api/projects", { method: "POST", body: input });
    await load();
  };

  const deleteProject = async (id: string) => {
    await api(`/api/projects/${id}`, { method: "DELETE" });
    await load();
  };

  const projects = useMemo(() => data?.projects ?? [], [data]);
  const canManageWorkspaces =
    !!me && hasPermission(me.permissions, "manage_workspaces");
  const canAutomate =
    !!me && hasPermission(me.permissions, "manage_automations");
  // Viewers and guests cannot change tasks, so the board does not offer to create them.
  const canEdit = !!me && hasPermission(me.permissions, "edit");
  const liveWorkspaces = (data?.workspaces ?? []).filter((w) => !w.archivedAt);
  // Admins finish the mandatory workspace and project before anything else is shown.
  const setupNeeded =
    !!data &&
    canManageWorkspaces &&
    (liveWorkspaces.length === 0 || projects.length === 0);
  const today = todayIso();
  const tags = useMemo(() => data?.tags ?? [], [data]);
  const people = useMemo(() => data?.people ?? [], [data]);
  // Filter values that no longer exist (a deleted tag or project) stop filtering.
  const activeProjects = projectFilter.filter(
    (id) => id === "none" || projects.some((p) => p.id === id),
  );
  const activeTags = tagFilter.filter((id) => tags.some((t) => t.id === id));
  const defaultProjectId =
    activeProjects.length === 1 && activeProjects[0] !== "none"
      ? activeProjects[0]
      : null;

  // Periods: each workspace's custom ones, plus the automatic ones its rule makes.
  const workspaceById = useMemo(
    () => new Map((data?.workspaces ?? []).map((w) => [w.id, w])),
    [data],
  );
  const customsOf = useMemo(() => {
    const map = new Map<string, CustomPeriod[]>();
    for (const p of data?.periods ?? []) {
      map.set(p.workspaceId, [
        ...(map.get(p.workspaceId) ?? []),
        { id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate },
      ]);
    }
    return map;
  }, [data]);
  const periodsOf = (w: Workspace) =>
    periodsAround(w.periodRule, customsOf.get(w.id) ?? [], today);
  const workspaceOfProject = useMemo(
    () => new Map(projects.map((p) => [p.id, p.workspaceId])),
    [projects],
  );
  /** The workspace and period a ticket sits in, from its project's workspace and its start date. Null when neither applies. */
  const placeOf = useCallback(
    (t: Task) => {
      const w = t.projectId
        ? workspaceById.get(workspaceOfProject.get(t.projectId) ?? "")
        : undefined;
      if (!w) return null;
      const period = periodForDate(
        w.periodRule,
        customsOf.get(w.id) ?? [],
        t.startDate,
      );
      return period ? { workspaceId: w.id, periodId: period.id } : null;
    },
    [workspaceById, workspaceOfProject, customsOf],
  );
  const openIn = (workspaceId: string, periodId: string) =>
    (data?.tasks ?? []).filter((t) => {
      const place = placeOf(t);
      return (
        t.status !== "done" &&
        place?.workspaceId === workspaceId &&
        place.periodId === periodId
      );
    }).length;

  // The period view, if the URL shows one: its name, its workspace, and the next period for rollover.
  const scopePeriod = parsePeriodScope(filter);
  const scopeWorkspace = scopePeriod
    ? workspaceById.get(scopePeriod.workspaceId)
    : undefined;
  const scopePeriodObj =
    scopeWorkspace && scopePeriod
      ? (periodsOf(scopeWorkspace).find((p) => p.id === scopePeriod.periodId) ??
        null)
      : null;
  const scopeNext =
    scopeWorkspace && scopePeriodObj
      ? nextPeriod(scopePeriodObj, periodsOf(scopeWorkspace))
      : null;
  const title =
    filter === "all"
      ? "All issues"
      : filter === "today"
        ? "Today"
        : scopePeriodObj
          ? `${scopePeriodObj.name} · ${scopeWorkspace?.name ?? ""}`
          : "Period";
  const inPeriodView = (t: Task) => {
    const place = placeOf(t);
    return (
      !!scopePeriod &&
      place?.workspaceId === scopePeriod.workspaceId &&
      place.periodId === scopePeriod.periodId
    );
  };
  // Open tickets in the period on screen. Rollover moves these, whatever the toolbar filters show.
  const openInView = scopePeriod
    ? (data?.tasks ?? []).filter((t) => t.status !== "done" && inPeriodView(t))
    : [];

  const createWorkspace = async (name: string) => {
    await api("/api/workspaces", { method: "POST", body: { name } });
    await load();
  };
  const renameWorkspace = async (id: string, name: string) => {
    await api(`/api/workspaces/${id}`, { method: "PATCH", body: { name } });
    await load();
  };
  const restoreWorkspace = async (w: Workspace) => {
    await api(`/api/workspaces/${w.id}/restore`, { method: "POST" });
    await load();
  };
  const createTag = async (workspaceId: string, name: string) => {
    const tag = await api<Tag>("/api/tags", {
      method: "POST",
      body: { workspaceId, name },
    });
    await load();
    return tag;
  };
  // A tag removed from every project no longer filters anything.

  const visible = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const projectIds = projectFilter.filter(
      (id) => id === "none" || projects.some((p) => p.id === id),
    );
    const tagIds = tagFilter.filter((id) => tags.some((t) => t.id === id));
    const assigneeIds = assigneeFilter.filter(
      (id) => id === "none" || people.some((p) => p.id === id),
    );
    const scoped = parsePeriodScope(filter);
    const inPeriod = (t: Task) => {
      const place = placeOf(t);
      return (
        !!scoped &&
        place?.workspaceId === scoped.workspaceId &&
        place.periodId === scoped.periodId
      );
    };
    return data.tasks.filter((t) => {
      const inScope =
        filter === "all" || (filter === "today" ? isToday(t) : inPeriod(t));
      const inProject =
        projectIds.length === 0 || projectIds.includes(t.projectId ?? "none");
      const inStatus =
        statusFilter.length === 0 || statusFilter.includes(t.status);
      const inPriority =
        priorityFilter.length === 0 || priorityFilter.includes(t.priority);
      const inTag =
        tagIds.length === 0 || tagIds.some((id) => t.tagIds.includes(id));
      const matches =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.notes.toLowerCase().includes(q);
      const inAssignee =
        assigneeIds.length === 0 ||
        assigneeIds.includes(t.assigneeId ?? "none");
      return (
        inScope &&
        inProject &&
        inStatus &&
        inPriority &&
        inTag &&
        inAssignee &&
        matches
      );
    });
  }, [
    data,
    filter,
    statusFilter,
    priorityFilter,
    tagFilter,
    assigneeFilter,
    people,
    projectFilter,
    query,
    projects,
    tags,
    placeOf,
  ]);

  const total = visible.length;
  const done = visible.filter((t) => t.status === "done").length;
  const overdue = visible.filter(
    (t) =>
      t.status !== "done" &&
      t.dueDate &&
      t.dueDate < new Date().toLocaleDateString("en-CA"),
  ).length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const quickAdd = (name: string) =>
    refuseIfReadOnly()
      ? Promise.resolve()
      : write(() =>
          api("/api/tasks", {
            method: "POST",
            body: {
              title: name,
              projectId: defaultProjectId,
              notes: "",
              status: "todo",
              priority: "medium",
              dueDate: null,
              startDate: scopePeriodObj?.startDate ?? today,
              endDate: scopePeriodObj?.startDate ?? today,
            },
          }),
        );

  const openNew = useCallback(
    (status: Status = "todo") => {
      if (!canEdit || setupNeeded) return;
      setTaskDialog({ open: true, task: null, status });
    },
    [canEdit, setupNeeded, setTaskDialog],
  );

  // Sheet import: creates the tasks one by one (each one is logged), then re-syncs once.
  const importTasks = async (list: TaskPayload[]) => {
    if (refuseIfReadOnly()) return;
    try {
      for (const t of list)
        await api("/api/tasks", { method: "POST", body: t });
    } finally {
      await load();
    }
  };

  const paletteActions: PaletteAction[] = [
    ...(canEdit
      ? [{ id: "new", label: "New task", run: () => openNew("todo") }]
      : []),
    { id: "today", label: "Go to Today", run: () => setFilter("today") },
    { id: "all", label: "Go to All issues", run: () => setFilter("all") },
    { id: "board", label: "Board view", run: () => chooseView("board") },
    { id: "list", label: "List view", run: () => chooseView("list") },
    { id: "sheet", label: "Sheet view", run: () => chooseView("sheet") },
    { id: "undo", label: "Undo last move", run: undo },
    {
      id: "settings",
      label: "Open settings",
      run: () => router.push("/settings"),
    },
    {
      id: "team",
      label: "Team and roles",
      run: () => router.push("/settings/team"),
    },
    {
      id: "profile",
      label: "Profile",
      run: () => router.push("/settings/profile"),
    },
    ...(canAutomate
      ? [
          {
            id: "automations",
            label: "Automations",
            run: () => router.push("/settings/automations"),
          },
        ]
      : []),
    ...(canEdit
      ? [
          {
            id: "import",
            label: "Import from sheet",
            run: () => router.push("/settings/import"),
          },
        ]
      : []),
  ];

  // Keyboard: N = new task, / = search, Esc in search clears it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      const typing =
        !!el &&
        (/INPUT|TEXTAREA|SELECT/.test(el.tagName) ||
          !!el.closest('[role="grid"]'));
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key.toLowerCase() === "n" && !typing) {
        e.preventDefault();
        openNew("todo");
      } else if (e.key === "Escape" && el === searchRef.current) {
        setQuery("");
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openNew]);

  const sidebar = (
    <Sidebar
      canManageWorkspaces={canManageWorkspaces}
      settingsActive={page === "settings"}
      collapsed={sidebarCollapsed}
      onToggle={toggleSidebar}
      workspaces={data?.workspaces ?? []}
      onCreateWorkspace={createWorkspace}
      onRenameWorkspace={renameWorkspace}
      onArchiveWorkspace={setArchiving}
      onRestoreWorkspace={restoreWorkspace}
      tasks={data?.tasks ?? []}
      filter={filter}
      onFilter={setFilter}
      periodsOf={periodsOf}
      openIn={openIn}
      onNewProject={(workspaceId) =>
        setProjectDialog({ open: true, project: null, workspaceId })
      }
      onPeriodSettings={(w) => setSettingsId(w.id)}
    />
  );
  const settingsWorkspace = settingsId
    ? workspaceById.get(settingsId)
    : undefined;
  const toolDialogs = (
    <>
      {settingsWorkspace && (
        <PeriodSettingsDialog
          open
          onOpenChange={(open) => !open && setSettingsId(null)}
          workspace={settingsWorkspace}
          customs={customsOf.get(settingsWorkspace.id) ?? []}
          today={today}
          onSaveRule={async (rule) => {
            await api(`/api/workspaces/${settingsWorkspace.id}`, {
              method: "PATCH",
              body: { periodRule: rule },
            });
            await load();
          }}
          onAddCustom={async (input) => {
            await api(`/api/workspaces/${settingsWorkspace.id}/periods`, {
              method: "POST",
              body: input,
            });
            await load();
          }}
          onUpdateCustom={async (id, input) => {
            await api(`/api/periods/${id}`, { method: "PATCH", body: input });
            await load();
          }}
          onDeleteCustom={async (id) => {
            await api(`/api/periods/${id}`, { method: "DELETE" });
            await load();
          }}
        />
      )}
    </>
  );

  // The open-ticket count on the Dock icon, when the app is installed (Chrome and Edge).
  useEffect(() => {
    if (!data) return;
    const open = data.tasks.filter((t) => t.status !== "done").length;
    const nav = navigator as Navigator & {
      setAppBadge?: (count: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    const update = open > 0 ? nav.setAppBadge?.(open) : nav.clearAppBadge?.();
    void update?.catch(() => {});
  }, [data]);

  const ticket = page === "task" ? (data?.tasks ?? []).find((t) => t.id === taskId) : undefined;
  const closeTicket = () => (openedFromApp.current ? router.back() : router.push("/"));

  if (page !== "board" && page !== "task") {
    const heading = page === "settings" ? "Settings" : "Ticket";
    return (
      <MotionConfig reducedMotion="user">
        <div className="flex h-full w-full overflow-hidden bg-background">
          {sidebar}
          <main
            className={cn(
              "flex min-w-0 flex-1 flex-col",
              "overflow-y-auto",
            )}
          >
            <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4 text-[13px]">
              <span className="text-muted-foreground">Tidal</span>
              <span className="text-faint">/</span>
              <h1 className="truncate font-medium">{heading}</h1>
            </header>
            <div
              className="mx-auto w-full max-w-5xl flex-1 px-6 py-8"
            >
              {page === "settings" && (
                <SettingsPage
                  section={section}
                  canAutomate={canAutomate}
                  canEdit={canEdit}
                  projects={projects}
                  onImport={importTasks}
                />
              )}
            </div>
          </main>
        </div>
        {toolDialogs}
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full w-full overflow-hidden bg-background">
        {sidebar}

        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-muted-foreground">Tidal</span>
              <span className="text-faint">/</span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.h1
                  key={title}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 6 }}
                  transition={{ duration: 0.16 }}
                  className="truncate font-medium"
                >
                  {title}
                </motion.h1>
              </AnimatePresence>
              <span className="text-[12px] tabular-nums text-faint">
                {total}
              </span>
            </div>

            <div className="ml-auto flex items-center gap-2">
              {scopePeriodObj && scopeNext && openInView.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Move ${openInView.length} open ticket${openInView.length === 1 ? "" : "s"} to ${scopeNext.name}?`,
                      )
                    )
                      return;
                    void write(() =>
                      Promise.all(
                        openInView.map((t) =>
                          api(`/api/tasks/${t.id}`, {
                            method: "PATCH",
                            body: shiftRange(
                              t.startDate,
                              t.endDate,
                              scopeNext.startDate,
                            ),
                          }),
                        ),
                      ),
                    );
                  }}
                  className="h-7 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                >
                  Roll over {openInView.length} to {scopeNext.name}
                </button>
              )}
              <MultiFilter
                label="Project"
                options={[
                  { value: "none", label: "No project" },
                  ...projects.map((p) => ({
                    value: p.id,
                    label: p.name,
                    dot: COLOR_META[p.color].dot,
                    onEdit: () =>
                      setProjectDialog({
                        open: true,
                        project: p,
                        workspaceId: null,
                      }),
                  })),
                ]}
                selected={activeProjects}
                onChange={setProjectFilter}
              />
              <MultiFilter
                label="Status"
                options={STATUSES.map((st) => ({
                  value: st,
                  label: STATUS_META[st].label,
                }))}
                selected={statusFilter}
                onChange={(v) => setStatusFilter(v as Status[])}
              />
              <MultiFilter
                label="Priority"
                options={PRIORITIES.map((pr) => ({
                  value: pr,
                  label: PRIORITY_META[pr].label,
                }))}
                selected={priorityFilter}
                onChange={(v) => setPriorityFilter(v as Priority[])}
              />
              {people.length > 0 && (
                <MultiFilter
                  label="Assignee"
                  options={[
                    { value: "none", label: "Unassigned" },
                    ...people.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  selected={assigneeFilter}
                  onChange={setAssigneeFilter}
                />
              )}
              {tags.length > 0 && (
                <MultiFilter
                  label="Tag"
                  options={tags.map((t) => ({ value: t.id, label: t.name }))}
                  selected={activeTags}
                  onChange={setTagFilter}
                />
              )}
              <label className="relative flex h-7 w-56 items-center rounded-md border border-border bg-surface transition-colors focus-within:border-border-strong focus-within:bg-surface-2">
                <Search
                  className="pointer-events-none absolute left-2 size-3.5 text-faint"
                  aria-hidden
                />
                <span className="sr-only">Search tasks</span>
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search"
                  className="h-full w-full bg-transparent pr-7 pl-7 text-[13px] outline-none placeholder:text-faint"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                    className="absolute right-1.5 grid size-4 place-items-center rounded text-faint hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                ) : (
                  <kbd className="kbd pointer-events-none absolute right-1.5">
                    /
                  </kbd>
                )}
              </label>

              <div
                role="radiogroup"
                aria-label="View"
                className="flex h-7 items-center rounded-md border border-border bg-surface p-0.5"
              >
                {(
                  [
                    { id: "list", label: "List", Icon: List },
                    { id: "board", label: "Board", Icon: LayoutGrid },
                    { id: "sheet", label: "Sheet", Icon: Table2 },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={view === id}
                    onClick={() => chooseView(id)}
                    className={cn(
                      "relative flex h-6 items-center gap-1.5 rounded px-2 text-xs transition-colors",
                      view === id
                        ? "text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {view === id && (
                      <motion.span
                        layoutId="view-active"
                        className="absolute inset-0 rounded bg-white/[0.08]"
                        transition={{
                          type: "spring",
                          stiffness: 500,
                          damping: 40,
                        }}
                      />
                    )}
                    <Icon className="relative size-3.5" aria-hidden />
                    <span className="relative">{label}</span>
                  </button>
                ))}
              </div>

              {canEdit && (
                <Button
                  size="sm"
                  onClick={() => openNew("todo")}
                  className="h-7 gap-1.5 px-2.5 text-[13px]"
                >
                  <Plus className="size-3.5" />
                  New task
                  <kbd className="kbd border-white/20 bg-white/10 text-primary-foreground/90">
                    N
                  </kbd>
                </Button>
              )}
            </div>
          </header>

          {setupNeeded && me ? (
            <SetupGuide
              me={me}
              workspaces={data?.workspaces ?? []}
              projects={projects}
              onCreateWorkspace={createWorkspace}
              onCreateProject={saveProject}
            />
          ) : (
            <>
              {data && !setupNeeded && (
                <NextSteps
                  // Read-only roles cannot add tickets, so the prompt for one is hidden for them.
                  hasTasks={(data.tasks ?? []).length > 0 || !canEdit}
                  canInvite={
                    !!me && hasPermission(me.permissions, "manage_team")
                  }
                  onAddTicket={() => openNew("todo")}
                  onInvite={() => router.push("/settings/team")}
                />
              )}
              <div className="flex h-9 shrink-0 items-center gap-4 border-b border-border px-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <div className="h-1 w-32 overflow-hidden rounded-full bg-white/[0.06]">
                    <motion.div
                      className="h-full rounded-full bg-primary"
                      initial={false}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                  <span className="tabular-nums">
                    {done}/{total} done
                  </span>
                </div>
                {overdue > 0 && (
                  <span className="text-[#f07590]">{overdue} overdue</span>
                )}
                {query && <span>Matching “{query}”</span>}
              </div>

              <AnimatePresence>
                {error && (
                  <motion.div
                    role="alert"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="shrink-0 overflow-hidden"
                  >
                    <div className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-[#f07590]">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      <span className="flex-1">{error}</span>
                      <button
                        type="button"
                        aria-label="Dismiss"
                        onClick={() => setError(null)}
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div
                className={cn(
                  "min-h-0 flex-1",
                  view === "sheet" || view === "board"
                    ? "flex flex-col overflow-hidden"
                    : "overflow-y-auto",
                )}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={view}
                    className={
                      view === "sheet" || view === "board"
                        ? "flex min-h-0 flex-1 flex-col"
                        : undefined
                    }
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14 }}
                  >
                    {view === "list" ? (
                      <ListView
                        tasks={visible}
                        projects={projects}
                        people={people}
                        collapsed={collapsed}
                        onToggleGroup={(s) =>
                          setCollapsed((c) => ({ ...c, [s]: !c[s] }))
                        }
                        onOpen={openTask}
                        onToggle={toggleTask}
                        onAddIn={(s) => openNew(s)}
                        onQuickAdd={quickAdd}
                        quickAddRef={quickAddRef}
                      />
                    ) : view === "sheet" ? (
                      <div className="flex min-h-0 flex-1 flex-col">
                        <SheetView
                          tasks={visible}
                          projects={projects}
                          people={people}
                          onPatch={patchTask}
                          onDelete={deleteTask}
                          onCreate={createRow}
                        />
                      </div>
                    ) : (
                      <Board
                        tasks={visible}
                        projects={projects}
                        people={people}
                        loading={!data}
                        onOpen={openTask}
                        onMove={moveTask}
                        onMoveMany={moveMany}
                        onPlace={placeTask}
                        onToggle={toggleTask}
                        onAddIn={(s) => openNew(s)}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </>
          )}
        </main>
      </div>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.at}
            role="status"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-lg border border-border-strong bg-surface-3 py-2 pr-2 pl-3 text-[13px] shadow-lg"
          >
            <span className="min-w-0 truncate text-muted-foreground">
              Moved {toast.label}
            </span>
            <button
              type="button"
              onClick={undo}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-primary transition-colors hover:bg-primary/10"
            >
              <Undo2 className="size-3.5" aria-hidden />
              Undo
              <kbd className="rounded border border-border px-1 text-[10px] text-faint">
                ⌘Z
              </kbd>
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setToast(null)}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-white/5 hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <CommandPalette
        tasks={data?.tasks ?? []}
        actions={paletteActions}
        onOpenTask={openTask}
      />

      <TaskDialog
        key="ticket"
        wide
        people={people}
        open={!!ticket}
        onOpenChange={(open) => {
          if (!open) closeTicket();
        }}
        task={ticket ?? null}
        tasks={data?.tasks ?? []}
        defaultStatus={ticket?.status ?? "todo"}
        projects={projects}
        defaultProjectId={ticket?.projectId ?? defaultProjectId}
        onSave={saveTask}
        tags={tags}
        onCreateTag={createTag}
        onDelete={deleteTask}
        onOpenTask={openTask}
        onPatch={patchTask}
        onAddSubtask={addSubtask}
      />
      <TaskDialog
        people={people}
        open={taskDialog.open}
        onOpenChange={(open) => setTaskDialog((s) => ({ ...s, open }))}
        task={taskDialog.task}
        tasks={data?.tasks ?? []}
        defaultStatus={taskDialog.status}
        projects={projects}
        defaultProjectId={defaultProjectId}
        onSave={saveTask}
        tags={tags}
        onCreateTag={createTag}
        onDelete={deleteTask}
        onOpenTask={openTask}
        onPatch={patchTask}
        onAddSubtask={addSubtask}
      />
      <ProjectDialog
        open={projectDialog.open}
        onOpenChange={(open) => setProjectDialog((s) => ({ ...s, open }))}
        project={projectDialog.project}
        onSave={saveProject}
        workspaces={(data?.workspaces ?? []).filter((w) => !w.archivedAt)}
        defaultWorkspaceId={projectDialog.workspaceId}
        onDelete={deleteProject}
        canDelete={projects.length > 1}
      />
      <ArchiveWorkspaceDialog
        workspace={archiving}
        onOpenChange={(open) => !open && setArchiving(null)}
        onArchived={load}
      />
    </MotionConfig>
  );
}
