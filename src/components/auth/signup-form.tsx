"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type AccountType = "organisation" | "personal";

const TYPES: { value: AccountType; title: string; body: string; icon: typeof User }[] = [
  { value: "organisation", title: "Organisation", body: "A team with its own workspaces, members and invites.", icon: Building2 },
  { value: "personal", title: "Just me", body: "A one-person team. You can invite people later.", icon: User },
];

/** Asks for the account type first: an organisation (with a name) or a one-person team (no name needed). */
export function SignUpForm() {
  const router = useRouter();
  const [accountType, setAccountType] = useState<AccountType>("organisation");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const organisation = accountType === "organisation";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { orgName, ...values } = Object.fromEntries(new FormData(event.currentTarget));
    const body = organisation ? { ...values, orgName, accountType } : { ...values, accountType };
    const response = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) {
      router.push("/");
      router.refresh();
      return;
    }
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    setError(payload.error ?? "Something went wrong. Try again.");
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Account type" className="grid grid-cols-2 gap-2">
        {TYPES.map((t) => {
          const selected = accountType === t.value;
          const Icon = t.icon;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setAccountType(t.value)}
              className={cn(
                "flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-primary",
                selected ? "border-primary bg-primary/10" : "border-border bg-surface-2 hover:border-border-strong",
              )}
            >
              <Icon className={cn("size-4", selected ? "text-primary" : "text-faint")} />
              <span className="text-[13px] font-medium">{t.title}</span>
              <span className="text-[11px] leading-snug text-muted-foreground">{t.body}</span>
            </button>
          );
        })}
      </div>

      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Your name
        <Input name="name" autoComplete="name" required />
      </label>
      <AnimatePresence initial={false}>
        {organisation && (
          <motion.label
            key="org"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-col gap-1 overflow-hidden text-xs text-muted-foreground"
          >
            Organisation name
            <Input name="orgName" required maxLength={60} placeholder="e.g. Acme Studio" />
          </motion.label>
        )}
      </AnimatePresence>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Email
        <Input name="email" type="email" autoComplete="email" required />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Password (at least 8 characters)
        <Input name="password" type="password" autoComplete="new-password" minLength={8} required />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Setup code (only if an admin set up your account)
        <Input name="claimCode" autoComplete="off" spellCheck={false} />
      </label>

      {error && <p role="alert" className="text-sm text-[#f07590]">{error}</p>}
      <Button type="submit" disabled={busy}>
        {organisation ? "Create organisation" : "Create my account"}
      </Button>
    </form>
  );
}
