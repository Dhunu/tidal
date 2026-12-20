"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Ban, ChevronLeft, ChevronRight, LogOut, PauseCircle, RotateCcw, Search, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/admin/admin-console";
import { api, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Status = "active" | "suspended" | "banned";
type UserRow = {
  id: string; name: string; email: string | null; status: Status; statusReason: string | null;
  superAdmin: boolean; createdAt: string | null; orgs: { id: string; name: string; role: string }[];
};
type Page = { total: number; page: number; pageSize: number; items: UserRow[] };
type Detail = {
  user: UserRow; statusChangedAt: string | null; sessions: number;
  audit: { id: string; at: string; action: string; actorName: string; detail: string }[];
  events: { id: string; at: string; kind: string; orgName: string | null }[];
  orgBans: { orgId: string; orgName: string; reason: string; at: string }[];
};
const EVENT_LABEL: Record<string, string> = {
  login: "Signed in", login_failed: "Failed sign-in", logout: "Signed out", password_changed: "Changed password", invite_accepted: "Accepted an invite",
};
const FILTERS: { id: "" | Status; label: string }[] = [
  { id: "", label: "All" }, { id: "active", label: "Active" }, { id: "suspended", label: "Suspended" }, { id: "banned", label: "Banned" },
];
const initial = (u: { name: string; email: string | null }) => (u.name || u.email || "?").charAt(0).toUpperCase();
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");

export function UsersView({ onError }: { onError: (m: string | null) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<"" | Status>("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Page | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const changeQuery = (value: string) => {
    setQ(value);
    setPage(0);
  };
  const changeStatus = (value: "" | Status) => {
    setStatus(value);
    setPage(0);
  };

  const load = useCallback(() => {
    const params = new URLSearchParams({ page: String(page) });
    if (debounced) params.set("q", debounced);
    if (status) params.set("status", status);
    api<Page>(`/api/admin/users?${params}`).then(setData).catch((e: unknown) => onError(errorMessage(e)));
  }, [debounced, status, page, onError]);

  useEffect(() => { load(); }, [load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-64 flex-1">
          <span className="sr-only">Search accounts</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
          <input
            value={q}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder="Search by name or email"
            className="h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-[13px] outline-none transition-colors placeholder:text-faint focus-visible:border-primary"
          />
        </label>
        <div role="group" aria-label="Filter by status" className="flex rounded-lg border border-border bg-surface p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => changeStatus(f.id)}
              className={cn("relative rounded-md px-3 py-1.5 text-[12px] transition-colors", status === f.id ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {status === f.id && <motion.span layoutId="user-filter" className="absolute inset-0 rounded-md bg-white/[0.08]" transition={{ duration: 0.2 }} />}
              <span className="relative">{f.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <table className="w-full text-left text-[13px]">
          <thead className="bg-white/[0.03] text-[12px] text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">Account</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Organisations</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Joined</th>
            </tr>
          </thead>
          <tbody>
            {!data && Array.from({ length: 4 }).map((_, i) => (
              <tr key={i} className="border-t border-border"><td colSpan={4} className="px-4 py-4"><div className="h-3 w-2/3 animate-pulse rounded bg-white/[0.06]" /></td></tr>
            ))}
            {data?.items.map((u) => (
              <tr
                key={u.id}
                onClick={() => setOpenId(u.id)}
                className="cursor-pointer border-t border-border transition-colors hover:bg-white/[0.03]"
              >
                <td className="px-4 py-3">
                  <button type="button" className="flex items-center gap-3 text-left focus-visible:outline-none" aria-label={`Open ${u.name}`}>
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[12px] font-medium">{initial(u)}</span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 font-medium">{u.name || "No name"} {u.superAdmin && <ShieldCheck className="size-3.5 text-primary" aria-label="Platform admin" />}</span>
                      <span className="block truncate text-[12px] text-faint">{u.email ?? "No email"}</span>
                    </span>
                  </button>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {u.orgs.length === 0 && <span className="text-faint">None</span>}
                    {u.orgs.map((o) => <span key={o.id} className="rounded bg-white/[0.06] px-1.5 py-px text-[11px]">{o.name}</span>)}
                  </div>
                </td>
                <td className="px-4 py-3"><StatusBadge status={u.status} /></td>
                <td className="px-4 py-3 text-muted-foreground tabular-nums">{day(u.createdAt)}</td>
              </tr>
            ))}
            {data && data.items.length === 0 && <tr><td colSpan={4} className="px-4 py-8 text-center text-faint">No accounts match.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-[12px] text-muted-foreground">
        <span>{data ? `${data.total.toLocaleString()} account${data.total === 1 ? "" : "s"}` : ""}</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
          <span className="tabular-nums">{page + 1} / {pages}</span>
          <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
        </div>
      </div>

      <AnimatePresence>
        {openId && <UserDrawer key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={load} onError={onError} />}
      </AnimatePresence>
    </div>
  );
}

function UserDrawer({ id, onClose, onChanged, onError }: { id: string; onClose: () => void; onChanged: () => void; onError: (m: string | null) => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState<null | "suspended" | "banned" | "active" | "signout" | "orgban">(null);
  const [banOrg, setBanOrg] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(() => {
    api<Detail>(`/api/admin/users/${id}`).then(setDetail).catch((e: unknown) => setLoadError(errorMessage(e)));
  }, [id]);
  useEffect(() => { reload(); }, [reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setNote(null);
    onError(null);
    try {
      await fn();
      setAction(null);
      setReason("");
      setNote(done);
      reload();
      onChanged();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const u = detail?.user;
  const locked = !!u?.superAdmin;
  const needsReason = action === "suspended" || action === "banned" || action === "orgban";

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} aria-hidden="true" />
      <motion.aside
        role="dialog"
        aria-modal="true"
        aria-label="Account details"
        className="fixed inset-y-0 right-0 z-50 flex w-[440px] max-w-full flex-col border-l border-border bg-surface shadow-2xl"
        initial={{ x: 440 }} animate={{ x: 0 }} exit={{ x: 440 }}
        transition={{ type: "spring", stiffness: 380, damping: 38 }}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-full bg-primary/20 text-[15px] font-semibold">{u ? initial(u) : "…"}</span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{u?.name || "Loading…"}</p>
              <p className="truncate text-[12px] text-muted-foreground">{u?.email ?? "No email"}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-5">
          {loadError && <p role="alert" className="text-sm text-[#f07590]">{loadError}</p>}
          {!detail && !loadError && <p className="text-sm text-faint">Loading…</p>}
          {u && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={u.status} />
                {u.superAdmin && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary ring-1 ring-inset ring-primary/25">Platform admin</span>}
                <span className="text-[12px] text-faint">{detail?.statusChangedAt ? `changed ${day(detail.statusChangedAt)}` : `joined ${day(u.createdAt)}`}</span>
              </div>
              {u.status !== "active" && u.statusReason && (
                <div className="rounded-lg border border-border bg-white/[0.03] p-3 text-[13px]">
                  <p className="text-[11px] uppercase tracking-wide text-faint">Reason</p>
                  <p className="mt-1">{u.statusReason}</p>
                </div>
              )}

              <section>
                <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">Organisations</h3>
                {u.orgs.length === 0 && <p className="text-sm text-faint">Not in any organisation.</p>}
                <ul className="flex flex-col gap-1.5">
                  {u.orgs.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-[13px]">
                      <span>{o.name}</span>
                      <span className="flex items-center gap-2">
                        <span className="text-[12px] text-muted-foreground">{o.role}</span>
                        {!locked && o.role !== "admin" && (
                          <Button size="sm" variant="ghost" className="text-rose-300" onClick={() => { setBanOrg({ id: o.id, name: o.name }); setAction("orgban"); }}>
                            Block from org
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {detail?.orgBans.length ? (
                  <ul className="mt-3 flex flex-col gap-1.5">
                    {detail.orgBans.map((b) => (
                      <li key={b.orgId} className="flex items-center justify-between gap-2 rounded-md border border-rose-500/25 bg-rose-500/[0.04] px-3 py-2 text-[12px]">
                        <span><span className="text-rose-300">Blocked from {b.orgName}</span> · {b.reason}</span>
                        {!locked && (
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/admin/users/${id}/org-ban?orgId=${b.orgId}`, { method: "DELETE" }), "Block lifted")}>
                            Lift block
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="mt-2 text-[12px] text-faint">Live sign-ins: {detail?.sessions ?? 0}</p>
              </section>

              {locked ? (
                <p className="rounded-lg border border-border p-3 text-[13px] text-muted-foreground">Platform admins can’t be suspended, banned or signed out from here.</p>
              ) : (
                <section className="flex flex-col gap-3">
                  <h3 className="text-[12px] font-medium text-muted-foreground">Actions</h3>
                  {action === null && (
                    <div className="flex flex-wrap gap-2">
                      {u.status !== "active" && (
                        <Button size="sm" variant="outline" onClick={() => setAction("active")}><RotateCcw className="size-3.5" /> Restore</Button>
                      )}
                      {u.status === "active" && (
                        <Button size="sm" variant="outline" onClick={() => setAction("suspended")}><PauseCircle className="size-3.5" /> Suspend</Button>
                      )}
                      {u.status !== "banned" && (
                        <Button size="sm" variant="outline" className="text-rose-300" onClick={() => setAction("banned")}><Ban className="size-3.5" /> Ban</Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setAction("signout")}><LogOut className="size-3.5" /> Sign out everywhere</Button>
                    </div>
                  )}
                  {action && (
                    <div className="flex flex-col gap-3 rounded-lg border border-border bg-white/[0.02] p-4">
                      <p className="text-[13px]">
                        {action === "suspended" && "Suspend this account? They can’t sign in, and current sessions end now. Their data stays."}
                        {action === "banned" && "Ban this account? Same as suspending, but meant to be final. Their data stays."}
                        {action === "active" && "Restore this account? They can sign in again straight away."}
                        {action === "signout" && "End every session of this account? They stay active and can sign in again."}
                        {action === "orgban" && `Remove this person from ${banOrg?.name ?? "this organisation"} and block them from rejoining it. Their account and other organisations stay.`}
                      </p>
                      {needsReason && (
                        <label className="flex flex-col gap-1.5 text-[12px] text-muted-foreground">
                          Reason (shown in the audit log)
                          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Why is this account being suspended or banned?" />
                        </label>
                      )}
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setAction(null)} disabled={busy}>Cancel</Button>
                        <Button
                          size="sm"
                          variant={action === "active" ? "default" : "destructive"}
                          disabled={busy || (needsReason && reason.trim() === "")}
                          onClick={() => {
                            if (action === "signout") return run(() => api(`/api/admin/users/${id}/sign-out`, { method: "POST" }), "Signed out everywhere");
                            if (action === "orgban" && banOrg) {
                              return run(() => api(`/api/admin/users/${id}/org-ban`, { method: "POST", body: { orgId: banOrg.id, reason } }), "Removed and blocked");
                            }
                            return run(
                              () => api(`/api/admin/users/${id}/status`, { method: "POST", body: { status: action, reason } }),
                              action === "active" ? "Account restored" : action === "banned" ? "Account banned" : "Account suspended",
                            );
                          }}
                        >
                          {action === "suspended" && "Suspend account"}
                          {action === "banned" && "Ban account"}
                          {action === "active" && "Restore account"}
                          {action === "signout" && "Sign out everywhere"}
                          {action === "orgban" && "Block from organisation"}
                        </Button>
                      </div>
                    </div>
                  )}
                  {note && <p role="status" className="text-[12px] text-emerald-300">{note}</p>}
                </section>
              )}

              <section>
                <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">Sign-in activity · last 90 days</h3>
                {detail?.events.length === 0 && <p className="text-sm text-faint">No recorded activity yet.</p>}
                <ul className="flex flex-col divide-y divide-border">
                  {detail?.events.map((e) => (
                    <li key={e.id} className="flex justify-between gap-3 py-2 text-[12px]">
                      <span>{EVENT_LABEL[e.kind] ?? e.kind}{e.orgName && <span className="text-muted-foreground"> · {e.orgName}</span>}</span>
                      <span className="text-faint tabular-nums">{new Date(e.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section>
                <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">History</h3>
                {detail?.audit.length === 0 && <p className="text-sm text-faint">No admin actions on this account yet.</p>}
                <ul className="flex flex-col divide-y divide-border">
                  {detail?.audit.map((a) => (
                    <li key={a.id} className="py-2 text-[12px]">
                      <span className="text-faint tabular-nums">{new Date(a.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>{" "}
                      <span className="font-mono text-[11px]">{a.action}</span> by {a.actorName}
                      {a.detail && <span className="text-muted-foreground"> — {a.detail}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      </motion.aside>
    </>
  );
}
