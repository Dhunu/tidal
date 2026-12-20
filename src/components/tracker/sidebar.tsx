"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import {
  Archive,
  CalendarRange,
  Inbox,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  Settings2,
  Sun,
} from "lucide-react";
import type { Task, Workspace } from "@/lib/model";
import { addDays, periodScope, todayIso, type Period } from "@/lib/periods";
import { errorMessage, isToday } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Props = {
  /** Every workspace the user can see, archived ones included (they are listed under Archived). */
  workspaces: Workspace[];
  tasks: Task[];
  /** Views and periods: "all", "today", or periodScope(workspace, period). Projects are filters, not views. */
  filter: string;
  onFilter: (id: string) => void;
  /** The periods of one workspace, automatic and custom, in date order. */
  periodsOf: (workspace: Workspace) => Period[];
  /** Open tickets sitting in one period of one workspace. */
  openIn: (workspaceId: string, periodId: string) => number;
  onNewProject: (workspaceId: string) => void;
  onPeriodSettings: (workspace: Workspace) => void;
  /** Settings is one place for profile, team, automations and import. */
  settingsActive: boolean;
  collapsed: boolean;
  onToggle: () => void;
  /** Admins only: they set how a workspace repeats (months, quarters or sprints). */
  canManageWorkspaces?: boolean;
  onCreateWorkspace: (name: string) => Promise<void>;
  onRenameWorkspace: (id: string, name: string) => Promise<void>;
  onArchiveWorkspace: (workspace: Workspace) => void;
  onRestoreWorkspace: (workspace: Workspace) => Promise<void>;
};

function NavItem({
  id,
  label,
  count,
  icon,
  active,
  onSelect,
}: {
  id: string;
  label: string;
  count: number;
  icon?: React.ReactNode;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-[13px] transition-colors",
        active
          ? "text-foreground"
          : "text-muted-foreground hover:bg-white/[0.03] hover:text-foreground",
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          className="absolute inset-0 rounded-md bg-white/[0.07]"
          transition={{ type: "spring", stiffness: 500, damping: 40 }}
        />
      )}
      <span className="relative flex min-w-0 flex-1 items-center gap-2">
        {icon}
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        <span className="text-[11px] tabular-nums text-faint">{count}</span>
      </span>
    </button>
  );
}

/** Inline name field for a new or renamed workspace. Enter saves, Escape cancels. */
function NameField({
  label,
  value,
  onChange,
  onSave,
  onCancel,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  invalid: boolean;
}) {
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onSave();
        if (e.key === "Escape") onCancel();
      }}
      onBlur={onCancel}
      aria-label={label}
      aria-invalid={invalid || undefined}
      maxLength={60}
      placeholder="Workspace name"
      className="h-6 w-full rounded-md bg-white/[0.05] px-2 text-[12px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    />
  );
}

/** The floating panel: an inset, rounded, lightly tinted card like the reference app. */
const panel =
  "overflow-hidden rounded-xl border border-border bg-[linear-gradient(180deg,rgba(94,106,210,0.18),rgba(15,16,17,0.92)_45%)] shadow-sm";

const iconButton =
  "grid size-5 shrink-0 place-items-center rounded text-faint opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100";

export function Sidebar({
  canManageWorkspaces = false,
  settingsActive,
  collapsed,
  onToggle,
  workspaces,
  tasks,
  filter,
  onFilter,
  periodsOf,
  openIn,
  onNewProject,
  onPeriodSettings,
  onCreateWorkspace,
  onRenameWorkspace,
  onArchiveWorkspace,
  onRestoreWorkspace,
}: Props) {
  // "new" while adding a workspace, a workspace id while renaming one, null otherwise.
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const open = (pred: (t: Task) => boolean) =>
    tasks.filter((t) => t.status !== "done" && pred(t)).length;
  const live = workspaces.filter((w) => !w.archivedAt);
  const archived = workspaces.filter((w) => w.archivedAt);

  function start(id: string, name = "") {
    setEditing(id);
    setDraft(name);
    setError(null);
  }

  async function save() {
    const name = draft.trim();
    if (!editing) return;
    if (!name) return setEditing(null);
    try {
      if (editing === "new") await onCreateWorkspace(name);
      else await onRenameWorkspace(editing, name);
      setEditing(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function restore(w: Workspace) {
    setError(null);
    try {
      await onRestoreWorkspace(w);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const field = (label: string) => (
    <NameField
      label={label}
      value={draft}
      onChange={setDraft}
      onSave={() => void save()}
      onCancel={() => setEditing(null)}
      invalid={!!error}
    />
  );

  const router = useRouter();
  async function signOut() {
    setError(null);
    const response = await fetch("/api/auth/logout", { method: "POST" }).catch(
      () => null,
    );
    if (!response?.ok) {
      setError("Could not log out. Check your connection and try again.");
      return;
    }
    router.push("/login");
    router.refresh();
  }
  // One element animates its width between the rail and the full sidebar, so collapsing never remounts it.
  const rail = (
    <>
        <button
          type="button"
          aria-label="Expand sidebar"
          onClick={onToggle}
          className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
        >
          <PanelLeftOpen className="size-4" />
        </button>
        <button
          type="button"
          aria-label="All issues"
          title="All issues"
          onClick={() => onFilter("all")}
          className={cn(
            "grid size-8 place-items-center rounded-md transition-colors hover:bg-white/5 hover:text-foreground",
            filter === "all"
              ? "bg-white/[0.07] text-foreground"
              : "text-muted-foreground",
          )}
        >
          <Inbox className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Today"
          title="Today"
          onClick={() => onFilter("today")}
          className={cn(
            "grid size-8 place-items-center rounded-md transition-colors hover:bg-white/5 hover:text-foreground",
            filter === "today"
              ? "bg-white/[0.07] text-foreground"
              : "text-muted-foreground",
          )}
        >
          <Sun className="size-4" />
        </button>
        <Link
          href="/settings"
          aria-label="Settings"
          title="Settings"
          className={cn(
            "mt-auto grid size-8 place-items-center rounded-md transition-colors hover:bg-white/5 hover:text-foreground",
            settingsActive
              ? "bg-white/[0.07] text-foreground"
              : "text-muted-foreground",
          )}
        >
          <Settings className="size-4" />
        </Link>
    </>
  );

  const full = (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 px-4">
        <span className="grid size-5 place-items-center rounded-[5px] bg-primary text-[11px] font-semibold text-primary-foreground">
          T
        </span>
        <span className="font-medium">Tidal</span>
        <button
          type="button"
          aria-label="Collapse sidebar"
          onClick={onToggle}
          className="ml-auto grid size-6 place-items-center rounded text-faint transition-colors hover:bg-white/5 hover:text-foreground"
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>

      <nav aria-label="Views" className="px-2 pb-3">
        <NavItem
          id="all"
          label="All issues"
          count={open(() => true)}
          icon={<Inbox className="size-3.5 shrink-0" />}
          active={filter === "all"}
          onSelect={onFilter}
        />
        <NavItem
          id="today"
          label="Today"
          count={tasks.filter(isToday).length}
          icon={<Sun className="size-3.5 shrink-0" />}
          active={filter === "today"}
          onSelect={onFilter}
        />
      </nav>

      <div className="flex h-7 items-center justify-between px-4">
        <span className="text-[11px] font-medium tracking-wide text-faint uppercase">
          Workspaces
        </span>
        <button
          type="button"
          aria-label="New workspace"
          onClick={() => start("new")}
          className="grid size-5 place-items-center rounded text-faint transition-colors hover:bg-white/5 hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pt-1 pb-2">
        {live.map((w) => {
          // Periods that ended more than a month ago are hidden; custom periods always show.
          const cutoff = addDays(todayIso(), -31);
          const periods = periodsOf(w).filter(
            (p) => p.custom || p.endDate >= cutoff,
          );
          return (
            <section key={w.id} aria-label={w.name} className="mb-2">
              <div className="group flex h-7 items-center gap-1 px-2">
                {editing === w.id ? (
                  <div className="min-w-0 flex-1">
                    {field(`Rename ${w.name}`)}
                  </div>
                ) : (
                  <>
                    <h3 className="min-w-0 flex-1 truncate text-[12px] font-medium text-muted-foreground">
                      {w.name}
                    </h3>
                    <button
                      type="button"
                      aria-label={`New project in ${w.name}`}
                      onClick={() => onNewProject(w.id)}
                      className={iconButton}
                    >
                      <Plus className="size-3" />
                    </button>
                    {canManageWorkspaces && (
                      <button
                        type="button"
                        aria-label={`Periods of ${w.name}`}
                        onClick={() => onPeriodSettings(w)}
                        className={iconButton}
                      >
                        <Settings2 className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Rename ${w.name}`}
                      onClick={() => start(w.id, w.name)}
                      className={iconButton}
                    >
                      <Pencil className="size-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Archive ${w.name}`}
                      title={
                        live.length <= 1
                          ? "Keep at least one workspace"
                          : undefined
                      }
                      disabled={live.length <= 1}
                      onClick={() => onArchiveWorkspace(w)}
                      className={cn(
                        iconButton,
                        "disabled:pointer-events-none disabled:opacity-30",
                      )}
                    >
                      <Archive className="size-3" />
                    </button>
                  </>
                )}
              </div>
              <div className="space-y-px">
                {periods.map((p) => {
                  const id = periodScope(w.id, p.id);
                  return (
                    <NavItem
                      key={id}
                      id={id}
                      label={p.name}
                      count={openIn(w.id, p.id)}
                      icon={
                        <CalendarRange
                          className="size-3.5 shrink-0 text-faint"
                          aria-hidden
                        />
                      }
                      active={filter === id}
                      onSelect={onFilter}
                    />
                  );
                })}
                {periods.length === 0 && (
                  <p className="px-2 py-1 text-xs text-faint">
                    {canManageWorkspaces
                      ? "No periods yet. Use the settings icon to choose how this workspace repeats."
                      : "No periods yet."}
                  </p>
                )}
              </div>
            </section>
          );
        })}

        {editing === "new" && (
          <div className="px-2 pb-2">{field("New workspace name")}</div>
        )}

        {archived.length > 0 && (
          <section
            aria-label="Archived workspaces"
            className="mt-3 border-t border-border pt-2"
          >
            <h3 className="px-2 pb-1 text-[11px] font-medium tracking-wide text-faint uppercase">
              Archived
            </h3>
            <ul className="space-y-px">
              {archived.map((w) => (
                <li
                  key={w.id}
                  className="group flex h-7 items-center gap-1 rounded-md px-2 text-[13px] text-muted-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">{w.name}</span>
                  <button
                    type="button"
                    aria-label={`Restore ${w.name}`}
                    onClick={() => void restore(w)}
                    className="grid size-5 shrink-0 place-items-center rounded text-faint transition-colors hover:text-foreground"
                  >
                    <RotateCcw className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {error && (
          <p role="alert" className="px-2 pt-1 text-xs text-[#f07590]">
            {error}
          </p>
        )}
      </div>

      <nav
        aria-label="Settings and account"
        className="border-t border-border px-2 py-2"
      >
        <Link
          href="/settings"
          aria-current={settingsActive ? "page" : undefined}
          className={cn(
            "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors hover:bg-white/[0.03] hover:text-foreground",
            settingsActive
              ? "bg-white/[0.07] text-foreground"
              : "text-muted-foreground",
          )}
        >
          <Settings className="size-3.5 shrink-0" />
          Settings
        </Link>
        <button
          type="button"
          onClick={signOut}
          className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-white/[0.03] hover:text-foreground"
        >
          <LogOut className="size-3.5 shrink-0" />
          Log out
        </button>
      </nav>

      <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[11px] text-faint">
        <span>Press</span>
        <span className="flex items-center gap-1">
          <kbd className="kbd">N</kbd> new
          <kbd className="kbd ml-1">/</kbd> search
        </span>
      </div>
    </>
  );

  return (
    <motion.aside
      aria-label={collapsed ? "Sidebar, collapsed" : undefined}
      initial={false}
      animate={{ width: collapsed ? 64 : 256 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="flex h-full shrink-0 flex-col overflow-hidden p-2"
    >
      <AnimatePresence initial={false} mode="wait">
        {collapsed ? (
          <motion.div
            key="rail"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={cn("flex h-full w-full shrink-0 flex-col items-center gap-1 py-3", panel)}
          >
            {rail}
          </motion.div>
        ) : (
          <motion.div
            key="full"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className={cn("flex h-full w-full shrink-0 flex-col", panel)}
          >
            {full}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.aside>
  );
}
