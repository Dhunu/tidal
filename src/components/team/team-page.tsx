"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { InviteForm } from "@/components/auth/team-panels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Team, TeamPerson } from "@/lib/cloud/tracker";
import type { RoleView } from "@/lib/cloud/roles";
import { CUSTOM_ROLE_NAME_MAX, PERMISSION_KEYS, PERMISSION_META, type PermissionKey, togglePermission } from "@/lib/permissions";
import { type Me } from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

const TABS = ["People", "Invites", "Roles & permissions"] as const;
type Tab = (typeof TABS)[number];

type Change = (fn: () => Promise<unknown>) => Promise<void>;

export function TeamPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("People");

  useEffect(() => {
    let live = true;
    api<Me>("/api/me").then((m) => live && setMe(m)).catch(() => undefined);
    api<Team>("/api/team")
      .then((t) => live && setTeam(t))
      .catch((e: unknown) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);

  const canManageTeam = !!me?.permissions.includes("manage_team");
  const canManageRoles = !!me?.permissions.includes("manage_roles");
  const visibleTabs = TABS.filter((t) => t !== "Invites" || canManageTeam);
  const roles = team?.roles ?? [];
  const reload = () =>
    api<Team>("/api/team")
      .then(setTeam)
      .catch((e: unknown) => setError(errorMessage(e)));

  /** Runs a change, shows any refusal, then reloads the team. */
  const change: Change = async (fn) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
    await reload();
  };

  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Team sections" className="flex gap-1 border-b border-border">
        {visibleTabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "relative px-3 pb-2.5 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-primary",
              tab === t ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t}
            {tab === t && (
              <motion.span layoutId="team-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" transition={{ duration: 0.25 }} />
            )}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]">
          {error}
        </p>
      )}

      <motion.div key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
        {tab === "People" && <PeopleTab team={team} roles={roles} canManage={canManageTeam} onChange={change} />}
        {tab === "Invites" && canManageTeam && <InvitesTab team={team} roles={roles} onChange={reload} onChangeAction={change} />}
        {tab === "Roles & permissions" && <RolesTab roles={roles} canManage={canManageRoles} onSaved={reload} />}
      </motion.div>
    </div>
  );
}

const selectClass = "h-8 rounded-lg border border-border bg-background px-2.5 text-[13px] text-foreground";

function PeopleTab({ team, roles, canManage, onChange }: { team: Team | null; roles: RoleView[]; canManage: boolean; onChange: Change }) {
  if (!team) return <p className="text-xs text-faint">Loading…</p>;
  const viewerIsAdmin = team.people.some((p) => p.isYou && p.role === "admin");
  return (
    <ul className="flex flex-col gap-2">
      {team.people.map((p) => (
        <PersonRow key={p.id} person={p} roles={roles} canManage={canManage} viewerIsAdmin={viewerIsAdmin} workspaces={team.workspaces} onChange={onChange} />
      ))}
    </ul>
  );
}

function PersonRow({
  person,
  roles,
  canManage: canManageTeam,
  viewerIsAdmin,
  workspaces,
  onChange,
}: {
  person: TeamPerson;
  roles: RoleView[];
  canManage: boolean;
  viewerIsAdmin: boolean;
  workspaces: Team["workspaces"];
  onChange: Change;
}) {
  const [openAccess, setOpenAccess] = useState(false);
  const [access, setAccess] = useState<string[]>(person.workspaceIds);
  const [confirming, setConfirming] = useState(false);
  const [confirmingAdmin, setConfirmingAdmin] = useState(false);
  const canManage = canManageTeam && !person.isYou;
  // The admin role is held by one person: only the current admin can hand it over, from the Make admin button.
  const canMakeAdmin = canManage && viewerIsAdmin && person.role !== "admin";
  const role = roles.find((r) => r.id === person.role);
  const roleName = role?.name ?? "Unknown role";
  // A role that sees every workspace ignores the list; the others see only what is ticked.
  const scoped = !!role && !role.permissions.includes("see_all_workspaces");

  return (
    <li className="rounded-lg border border-border bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[12px] font-medium uppercase">
          {(person.name || "?").charAt(0)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[13px] font-medium">
            {person.name}
            {person.isYou && <span className="rounded bg-white/[0.06] px-1.5 py-px text-[11px] font-normal text-muted-foreground">You</span>}
          </p>
          {person.email && <p className="truncate text-xs text-faint">{person.email}</p>}
        </div>

        {canManage ? (
          <select
            aria-label={`Role for ${person.name}`}
            value={person.role}
            onChange={(e) => onChange(() => api(`/api/team/${person.id}`, { method: "PATCH", body: { role: e.target.value } }))}
            className={selectClass}
          >
            {roles
              .filter((r) => r.id !== "admin" || person.role === "admin")
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </select>
        ) : (
          <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">{roleName}</span>
        )}

        {canMakeAdmin &&
          (confirmingAdmin ? (
            <Button size="sm" onClick={() => onChange(() => api(`/api/team/${person.id}/transfer`, { method: "POST" }))}>
              Confirm: you become a member
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setConfirmingAdmin(true)}>
              Make admin
            </Button>
          ))}

        {canManage && scoped && (
          <Button
            variant="outline"
            size="sm"
            aria-expanded={openAccess}
            onClick={() => {
              setAccess(person.workspaceIds);
              setOpenAccess((o) => !o);
            }}
          >
            Workspaces · {person.workspaceIds.length}
          </Button>
        )}
        {canManage &&
          (confirming ? (
            <Button variant="destructive" size="sm" onClick={() => onChange(() => api(`/api/team/${person.id}`, { method: "DELETE" }))}>
              Confirm remove
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              Remove
            </Button>
          ))}
      </div>

      {openAccess && canManage && scoped && (
        <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {roleName} sees only the workspaces ticked here. Roles that can see every workspace are not limited.
          </p>
          {workspaces.length === 0 && <p className="text-xs text-faint">No workspaces yet.</p>}
          <div className="flex flex-wrap gap-2">
            {workspaces.map((w) => {
              const on = access.includes(w.id);
              return (
                <label
                  key={w.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-[13px] transition-colors",
                    on ? "border-primary bg-primary/10" : "border-border hover:border-border-strong",
                  )}
                >
                  <input
                    type="checkbox"
                    className="accent-[var(--primary)]"
                    checked={on}
                    onChange={() => setAccess((a) => (on ? a.filter((x) => x !== w.id) : [...a, w.id]))}
                  />
                  {w.name}
                </label>
              );
            })}
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={() => onChange(() => api(`/api/team/${person.id}`, { method: "PATCH", body: { workspaceIds: access } }))}>
              Save access
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function InvitesTab({
  team,
  roles,
  onChange,
  onChangeAction,
}: {
  team: Team | null;
  roles: RoleView[];
  onChange: () => Promise<void>;
  onChangeAction: Change;
}) {
  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-3 text-[14px] font-medium">Invite someone</h2>
        <InviteForm roles={roles} onCreated={onChange} />
      </section>
      <section>
        <h2 className="mb-2 text-[13px] font-medium text-muted-foreground">Waiting for an answer</h2>
        {team?.invites.length === 0 && <p className="text-xs text-faint">No pending invites.</p>}
        <ul className="flex flex-col gap-2">
          {team?.invites.map((i) => (
            <li key={i.id} className="flex items-center gap-3 rounded-md border border-dashed border-border px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{i.email}</span>
              <span className="text-xs text-muted-foreground">{roles.find((r) => r.id === i.role)?.name ?? "Unknown role"}</span>
              <span className="text-xs text-faint">expires {new Date(i.expiresAt).toLocaleDateString()}</span>
              <Button variant="ghost" size="sm" onClick={() => onChangeAction(() => api(`/api/invites/${i.id}`, { method: "DELETE" }))}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The editor is open for a new role, for one custom role, or to show a predefined role read-only. */
type Editing = { mode: "new" } | { mode: "edit"; role: RoleView } | { mode: "view"; role: RoleView } | null;

function RolesTab({ roles, canManage, onSaved }: { roles: RoleView[]; canManage: boolean; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: string) => {
    setError(null);
    try {
      await api(`/api/roles/${id}`, { method: "DELETE" });
      setDeleting(null);
      setEditing(null);
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Predefined roles are fixed. Custom roles are a name and a checklist of what the role may do.
        </p>
        {canManage && (
          <Button size="sm" onClick={() => setEditing({ mode: "new" })}>
            New custom role
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-[#f07590]">
          {error}
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2">
        {roles.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
            <div className="flex items-center gap-2">
              <p className="text-[13px] font-medium">{r.name}</p>
              <span className="rounded bg-white/[0.06] px-1.5 py-px text-[11px] text-muted-foreground">
                {r.predefined ? "Predefined" : "Custom"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {r.predefined ? r.summary : `${r.permissions.length} of ${PERMISSION_KEYS.length} permissions`}
            </p>
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              {r.predefined || !canManage ? (
                <Button variant="outline" size="sm" onClick={() => setEditing({ mode: "view", role: r })}>
                  View permissions
                </Button>
              ) : (
                <>
                  <Button variant="outline" size="sm" onClick={() => setEditing({ mode: "edit", role: r })}>
                    Edit
                  </Button>
                  {deleting === r.id ? (
                    <Button variant="destructive" size="sm" onClick={() => remove(r.id)}>
                      Confirm delete
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(r.id)}>
                      Delete
                    </Button>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {editing && (
        <Dialog open onOpenChange={(open) => !open && setEditing(null)}>
          <DialogContent className="w-[min(520px,calc(100vw-2rem))] max-w-none gap-0 overflow-y-auto rounded-xl border-border-strong bg-surface p-0 sm:max-w-none">
            <DialogTitle className="sr-only">
              {editing.mode === "new" ? "New custom role" : editing.mode === "view" ? `${editing.role.name} permissions` : `Edit ${editing.role.name}`}
            </DialogTitle>
            <RoleEditor
              key={editing.mode === "new" ? "new" : editing.role.id}
              editing={editing}
              onClose={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await onSaved();
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function RoleEditor({
  editing,
  onClose,
  onSaved,
}: {
  editing: Exclude<Editing, null>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const readOnly = editing.mode === "view";
  const base = editing.mode === "new" ? null : editing.role;
  const [name, setName] = useState(base?.name ?? "");
  const [permissions, setPermissions] = useState<PermissionKey[]>(base?.permissions ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (editing.mode === "new") await api("/api/roles", { method: "POST", body: { name, permissions } });
      else await api(`/api/roles/${editing.role.id}`, { method: "PATCH", body: { name, permissions } });
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={readOnly ? `${base?.name} permissions` : "Role editor"} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="role-name" className="text-xs text-muted-foreground">
          Role name
        </label>
        {readOnly ? (
          <p id="role-name" className="text-[13px] font-medium">{base?.name}</p>
        ) : (
          <Input id="role-name" value={name} maxLength={CUSTOM_ROLE_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="e.g. Finance reviewer" />
        )}
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs text-muted-foreground">
          {readOnly ? "What this role can do" : "What this role can do. Ticking a permission also ticks what it needs."}
        </legend>
        {PERMISSION_KEYS.map((key) => {
          const meta = PERMISSION_META[key];
          const on = permissions.includes(key);
          return (
            <label key={key} className={cn("flex items-start gap-2.5 rounded-md px-1 py-1.5 text-[13px]", readOnly ? "" : "cursor-pointer")}>
              <input
                type="checkbox"
                className="mt-0.5 accent-[var(--primary)]"
                checked={on}
                disabled={readOnly}
                onChange={() => setPermissions((p) => togglePermission(p, key))}
              />
              <span className="flex flex-col">
                {meta.label}
                {meta.requires.length > 0 && (
                  <span className="text-xs text-faint">Needs: {meta.requires.map((r) => PERMISSION_META[r].action).join(", ")}</span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>

      {error && (
        <p role="alert" className="text-xs text-[#f07590]">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          {readOnly ? "Close" : "Cancel"}
        </Button>
        {!readOnly && (
          <Button size="sm" disabled={busy || name.trim() === "" || permissions.length === 0} onClick={save}>
            {editing.mode === "new" ? "Create role" : "Save role"}
          </Button>
        )}
      </div>
    </section>
  );
}
