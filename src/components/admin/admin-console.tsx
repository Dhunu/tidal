"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Flag, LayoutDashboard, LogOut, ScrollText, ShieldCheck, Users } from "lucide-react";
import { api, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { UsersView } from "@/components/admin/users-view";
import { ReportsView } from "@/components/admin/reports-view";

export type AdminView = "overview" | "users" | "organisations" | "reports" | "audit";
const NAV: { id: AdminView; label: string; icon: typeof Users; href: string }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/admin" },
  { id: "users", label: "Users", icon: Users, href: "/admin/users" },
  { id: "organisations", label: "Organisations", icon: Building2, href: "/admin/organisations" },
  { id: "reports", label: "Reports", icon: Flag, href: "/admin/reports" },
  { id: "audit", label: "Audit log", icon: ScrollText, href: "/admin/audit" },
];

type Overview = {
  totals: { users: number; active: number; suspended: number; banned: number; orgs: number; memberships: number; workspaces: number; tasks: number; comments: number; sessions: number };
  recent: AuditRow[];
};
type AuditRow = { id: string; at: string; action: string; actorName: string; targetId: string; targetName: string; detail: string };
type Org = { id: string; name: string; kind: string; members: number; workspaces: number; tasks: number };

/** The sidebar and logout. Lives in the /admin layout, so it stays mounted while only the right-hand side changes. */
export function AdminShell({ email, children }: { email: string; children: ReactNode }) {
  const router = useRouter();
  const view = viewOf(usePathname());
  const [error, setError] = useState<string | null>(null);

  async function logout() {
    const response = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      setError("Could not log out. Try again.");
      return;
    }
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex h-full bg-background text-foreground">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-surface">
        <div className="flex items-center gap-2.5 px-4 py-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/20 text-primary">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[13px] font-semibold">Tidal admin</p>
            <p className="text-[11px] text-faint">Platform console</p>
          </div>
        </div>
        <nav aria-label="Admin sections" className="flex flex-1 flex-col gap-0.5 px-2">
          {NAV.map((item) => {
            const Icon = item.icon;
            const on = view === item.id;
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-primary",
                  on ? "text-foreground" : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground",
                )}
              >
                {on && <motion.span layoutId="admin-nav" className="absolute inset-0 rounded-md bg-white/[0.07]" transition={{ duration: 0.25 }} />}
                <Icon className="relative size-4" aria-hidden="true" />
                <span className="relative">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-border p-3">
          <p className="truncate px-1 text-[12px] text-muted-foreground" title={email}>{email}</p>
          <button type="button" onClick={logout} className="mt-2 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-muted-foreground hover:bg-white/[0.04] hover:text-foreground">
            <LogOut className="size-4" aria-hidden="true" /> Log out
          </button>
          {error && <p role="alert" className="mt-2 px-1 text-xs text-[#f07590]">{error}</p>}
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">{children}</main>
    </div>
  );
}

function viewOf(pathname: string): AdminView {
  const slug = pathname.split("/")[2];
  return NAV.find((n) => n.id === slug)?.id ?? "overview";
}

/** The right-hand side: header and the view. Only this part changes between pages. */
export function AdminPanel({ view }: { view: AdminView }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
        <header className="sticky top-0 z-10 border-b border-border bg-background/90 px-8 py-4 backdrop-blur">
          <h1 className="text-[18px] font-semibold">{NAV.find((n) => n.id === view)?.label}</h1>
          <p className="text-[12px] text-muted-foreground">
            {view === "overview" && "Everyone on Tidal, at a glance. Counts only; ticket text is never shown here."}
            {view === "users" && "Find an account, see its organisations, and suspend, ban or restore it."}
            {view === "organisations" && "Every organisation, with its size."}
            {view === "reports" && "Comments members or AI review flagged. Dismiss them, or suspend or ban the author."}
            {view === "audit" && "Every action taken from this console, newest first."}
          </p>
        </header>
        {error && <p role="alert" className="mx-8 mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]">{error}</p>}
        <div className="px-8 py-6">
          <AnimatePresence mode="wait">
            <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              {view === "overview" && <OverviewView onError={setError} />}
              {view === "users" && <UsersView onError={setError} />}
              {view === "organisations" && <OrgsView onError={setError} />}
              {view === "reports" && <ReportsView onError={setError} />}
              {view === "audit" && <AuditView onError={setError} />}
            </motion.div>
          </AnimatePresence>
        </div>
    </>
  );
}

export const STATUS_STYLE = {
  active: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/25",
  suspended: "bg-amber-500/15 text-amber-300 ring-amber-500/25",
  banned: "bg-rose-500/15 text-rose-300 ring-rose-500/25",
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_STYLE }) {
  const label = status === "active" ? "Active" : status === "suspended" ? "Suspended" : "Banned";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", STATUS_STYLE[status])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {label}
    </span>
  );
}

const number = (n: number) => n.toLocaleString();
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-emerald-300" : tone === "warn" ? "text-amber-300" : tone === "bad" ? "text-rose-300" : "text-foreground";
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className={cn("mt-2 text-[28px] font-semibold tabular-nums", color)}>{number(value)}</p>
    </div>
  );
}

function OverviewView({ onError }: { onError: (m: string | null) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    api<Overview>("/api/admin/overview").then(setData).catch((e: unknown) => onError(errorMessage(e)));
  }, [onError]);
  if (!data) return <p className="text-sm text-faint">Loading…</p>;
  const t = data.totals;
  const share = (n: number) => (t.users ? `${(n / t.users) * 100}%` : "0%");
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Accounts" value={t.users} />
        <Stat label="Active" value={t.active} tone="good" />
        <Stat label="Suspended" value={t.suspended} tone="warn" />
        <Stat label="Banned" value={t.banned} tone="bad" />
        <Stat label="Organisations" value={t.orgs} />
        <Stat label="Memberships" value={t.memberships} />
        <Stat label="Tickets" value={t.tasks} />
        <Stat label="Signed-in sessions" value={t.sessions} />
      </div>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="text-[13px] font-medium">Accounts by status</h2>
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label={`${t.active} active, ${t.suspended} suspended, ${t.banned} banned`}>
          <motion.span className="bg-emerald-400" initial={{ width: 0 }} animate={{ width: share(t.active) }} transition={{ duration: 0.6 }} />
          <motion.span className="bg-amber-400" initial={{ width: 0 }} animate={{ width: share(t.suspended) }} transition={{ duration: 0.6, delay: 0.05 }} />
          <motion.span className="bg-rose-400" initial={{ width: 0 }} animate={{ width: share(t.banned) }} transition={{ duration: 0.6, delay: 0.1 }} />
        </div>
        <div className="mt-3 flex gap-5 text-[12px] text-muted-foreground">
          <span>{number(t.active)} active</span><span>{number(t.suspended)} suspended</span><span>{number(t.banned)} banned</span>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="text-[13px] font-medium">Recent actions</h2>
        {data.recent.length === 0 && <p className="mt-3 text-sm text-faint">Nothing yet.</p>}
        <ul className="mt-3 divide-y divide-border">
          {data.recent.map((r) => <AuditItem key={r.id} row={r} />)}
        </ul>
      </section>
    </div>
  );
}

function AuditItem({ row }: { row: AuditRow }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
      <span className="w-32 shrink-0 text-[12px] text-faint tabular-nums">{when(row.at)}</span>
      <span className="text-muted-foreground">{row.actorName}</span>
      <span className="rounded bg-white/[0.06] px-1.5 py-px font-mono text-[11px]">{row.action}</span>
      <span>{row.targetName}</span>
      {row.detail && <span className="truncate text-[12px] text-muted-foreground">— {row.detail}</span>}
    </li>
  );
}

function OrgsView({ onError }: { onError: (m: string | null) => void }) {
  const [items, setItems] = useState<Org[] | null>(null);
  useEffect(() => {
    api<{ items: Org[] }>("/api/admin/orgs").then((r) => setItems(r.items)).catch((e: unknown) => onError(errorMessage(e)));
  }, [onError]);
  if (!items) return <p className="text-sm text-faint">Loading…</p>;
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <table className="w-full text-left text-[13px]">
        <thead className="bg-white/[0.03] text-[12px] text-muted-foreground">
          <tr><th scope="col" className="px-4 py-2.5 font-medium">Organisation</th><th scope="col" className="px-4 py-2.5 font-medium">Type</th><th scope="col" className="px-4 py-2.5 text-right font-medium">People</th><th scope="col" className="px-4 py-2.5 text-right font-medium">Workspaces</th><th scope="col" className="px-4 py-2.5 text-right font-medium">Tickets</th></tr>
        </thead>
        <tbody>
          {items.map((o) => (
            <tr key={o.id} className="border-t border-border transition-colors hover:bg-white/[0.02]">
              <td className="px-4 py-3 font-medium">{o.name}</td>
              <td className="px-4 py-3 text-muted-foreground">{o.kind === "personal" ? "One-person team" : "Organisation"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{number(o.members)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{number(o.workspaces)}</td>
              <td className="px-4 py-3 text-right tabular-nums">{number(o.tasks)}</td>
            </tr>
          ))}
          {items.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-faint">No organisations yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function AuditView({ onError }: { onError: (m: string | null) => void }) {
  const [items, setItems] = useState<AuditRow[] | null>(null);
  useEffect(() => {
    api<{ items: AuditRow[] }>("/api/admin/audit").then((r) => setItems(r.items)).catch((e: unknown) => onError(errorMessage(e)));
  }, [onError]);
  if (!items) return <p className="text-sm text-faint">Loading…</p>;
  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      {items.length === 0 && <p className="text-sm text-faint">No actions yet.</p>}
      <ul className="divide-y divide-border">{items.map((r) => <AuditItem key={r.id} row={r} />)}</ul>
    </section>
  );
}
