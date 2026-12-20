"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Needs the manage-team permission. Shows the invite link once, because email delivery is not built yet. */
export function InviteForm({ roles, onCreated }: { roles: { id: string; name: string }[]; onCreated?: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // React clears currentTarget after the event, so keep the form before the first await.
    const form = event.currentTarget;
    setBusy(true);
    setError(null);
    const values = Object.fromEntries(new FormData(form));
    const response = await fetch("/api/invites", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
    setBusy(false);
    if (!response.ok || !body.url) {
      setError(body.error ?? "Could not create the invite.");
      return;
    }
    setLink(body.url);
    form.reset();
    onCreated?.();
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Email to invite
          <Input name="email" type="email" required />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Role
          <select name="role" defaultValue={roles.find((r) => r.id === "member")?.id ?? roles[0]?.id} className="h-8 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground">
            {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </select>
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>Create invite link</Button>
      </form>
      {link && (
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <p>Send this link to them. It works once and expires in 7 days.</p>
          <code className="break-all rounded-md border border-border bg-surface-2 p-2 text-foreground">{link}</code>
          <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(link)}>
            Copy link
          </Button>
        </div>
      )}
    </div>
  );
}
