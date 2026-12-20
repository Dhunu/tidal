"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type AuthField = { name: string; label: string; type?: string; autoComplete?: string };

/** Posts the fields as JSON and moves to redirectTo on success. Errors come from the API as { error }. */
export function AuthForm({
  endpoint, fields, submitLabel, redirectTo, extra,
}: {
  endpoint: string;
  fields: AuthField[];
  submitLabel: string;
  redirectTo: string;
  extra?: Record<string, string>;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...values, ...extra }),
    });
    if (response.ok) {
      router.push(redirectTo);
      router.refresh();
      return;
    }
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    setError(body.error ?? "Something went wrong. Try again.");
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      {fields.map((field) => (
        <label key={field.name} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {field.label}
          <Input name={field.name} type={field.type ?? "text"} autoComplete={field.autoComplete} required />
        </label>
      ))}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy}>{submitLabel}</Button>
    </form>
  );
}

export function AuthCard({ title, children, footer }: { title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="flex h-full overflow-y-auto p-6">
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="m-auto flex w-full max-w-sm flex-col gap-5 rounded-xl border border-border-strong bg-surface p-6 shadow-lg"
      >
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <span className="flex size-6 items-center justify-center rounded-md bg-primary text-[12px] font-semibold text-white">T</span>
          Tidal
        </div>
        <h1 className="text-lg font-medium text-foreground">{title}</h1>
        {children}
        {footer && <div className="text-xs text-muted-foreground">{footer}</div>}
      </motion.section>
    </main>
  );
}
