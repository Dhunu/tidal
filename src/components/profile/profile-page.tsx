"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type Me } from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";

export function ProfilePage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function switchTo(orgId: string) {
    setError(null);
    try {
      await api("/api/me/switch-org", { method: "POST", body: { orgId } });
      router.push("/");
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    let live = true;
    api<Me>("/api/me")
      .then((m) => live && setMe(m))
      .catch((e: unknown) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);

  if (!me) return error ? <p role="alert" className="text-sm text-[#f07590]">{error}</p> : <p className="text-xs text-faint">Loading…</p>;

  return (
    <div className="flex flex-col gap-6">
      <section className="flex items-center gap-4 rounded-lg border border-border bg-surface p-4">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/20 text-lg font-medium uppercase">
          {(me.name || "?").charAt(0)}
        </span>
        <div className="min-w-0 text-[13px]">
          <p className="text-[15px] font-medium">{me.name}</p>
          <p className="truncate text-muted-foreground">{me.email}</p>
          <p className="mt-1 text-xs text-faint">
            {me.orgKind === "personal" ? "One-person team" : me.orgName} · {me.roleName}
          </p>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-surface p-4">
        <h2 className="mb-3 text-[14px] font-medium">Organisations</h2>
        <ul className="flex flex-col gap-2">
          {me.organisations.map((o) => (
            <li key={o.id} className="flex items-center gap-3 rounded-md border border-border bg-surface-2 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.id === me.orgId ? (
                <span className="text-xs text-primary">Current</span>
              ) : (
                <Button variant="outline" size="sm" onClick={() => switchTo(o.id)}>
                  Switch
                </Button>
              )}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mt-2 text-xs text-[#f07590]">{error}</p>}
      </section>

      <NameForm key={me.name} initial={me.name} onSaved={(name) => setMe({ ...me, name })} />
      <PasswordForm />

      <section className="flex items-center justify-between rounded-lg border border-border bg-surface p-4">
        <div>
          <p className="text-[13px] font-medium">Sign out</p>
          <p className="text-xs text-muted-foreground">Ends this session on this device.</p>
        </div>
        <LogoutButton />
      </section>
    </div>
  );
}

function NameForm({ initial, onSaved }: { initial: string; onSaved: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await api("/api/me", { method: "PATCH", body: { name: name.trim() } });
      onSaved(name.trim());
      setMessage({ kind: "ok", text: "Name saved." });
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      <h2 className="mb-3 text-[14px] font-medium">Your name</h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="profile-name" className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Shown to your team
          <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </label>
        <Feedback message={message} />
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || !name.trim()}>Save name</Button>
        </div>
      </form>
    </section>
  );
}

function PasswordForm() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setMessage(null);
    if (values.newPassword !== values.confirm) {
      setMessage({ kind: "error", text: "The new passwords do not match." });
      return;
    }
    setBusy(true);
    try {
      await api("/api/me/password", { method: "POST", body: { currentPassword: values.currentPassword, newPassword: values.newPassword } });
      form.reset();
      setMessage({ kind: "ok", text: "Password changed. You are signed out on your other devices." });
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    }
    setBusy(false);
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-4">
      <h2 className="mb-3 text-[14px] font-medium">Password</h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Current password
          <Input name="currentPassword" type="password" autoComplete="current-password" required />
        </label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          New password (at least 8 characters)
          <Input name="newPassword" type="password" autoComplete="new-password" minLength={8} required />
        </label>
        <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          Repeat new password
          <Input name="confirm" type="password" autoComplete="new-password" minLength={8} required />
        </label>
        <Feedback message={message} />
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>Change password</Button>
        </div>
      </form>
    </section>
  );
}

function Feedback({ message }: { message: { kind: "ok" | "error"; text: string } | null }) {
  if (!message) return null;
  return message.kind === "error" ? (
    <p role="alert" className="text-xs text-[#f07590]">{message.text}</p>
  ) : (
    <p role="status" className="text-xs text-primary">{message.text}</p>
  );
}

function LogoutButton() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  async function logout() {
    setError(null);
    const response = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    if (!response?.ok) {
      setError("Could not log out. Try again.");
      return;
    }
    router.push("/login");
    router.refresh();
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" variant="outline" size="sm" onClick={logout}>
        Log out
      </Button>
      {error && <p role="alert" className="text-xs text-[#f07590]">{error}</p>}
    </div>
  );
}
