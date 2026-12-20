"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Workspace } from "@/lib/model";
import {
  PERIOD_KINDS,
  PERIOD_KIND_LABEL,
  SPRINT_DAYS_MAX,
  SPRINT_DAYS_MIN,
  type CustomPeriod,
  type PeriodKind,
  type PeriodRule,
} from "@/lib/periods";
import { errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace: Workspace;
  /** Custom periods of this workspace. */
  customs: CustomPeriod[];
  today: string;
  onSaveRule: (rule: PeriodRule) => Promise<void>;
  onAddCustom: (input: Omit<CustomPeriod, "id">) => Promise<void>;
  onUpdateCustom: (
    id: string,
    input: Omit<CustomPeriod, "id">,
  ) => Promise<void>;
  onDeleteCustom: (id: string) => Promise<void>;
};

const field =
  "h-8 rounded-md border border-border-strong bg-surface-2 px-2 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * How a workspace cuts its time. Automatic periods repeat from the rule; custom periods are fixed date ranges.
 * Admins only (the server checks too).
 */
export function PeriodSettingsDialog({
  open,
  onOpenChange,
  workspace,
  customs,
  today,
  onSaveRule,
  onAddCustom,
  onUpdateCustom,
  onDeleteCustom,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[10%] w-[min(560px,calc(100vw-2rem))] max-w-none translate-y-0 gap-0 overflow-hidden rounded-xl border-border-strong bg-surface p-0 sm:max-w-none">
        <DialogTitle className="px-5 pt-5 pb-1 text-base font-medium">
          Periods in {workspace.name}
        </DialogTitle>
        <p className="px-5 pb-4 text-xs text-muted-foreground">
          The sidebar lists these periods. Each ticket sits in the period that
          holds its start date.
        </p>
        <div className="max-h-[75vh] space-y-6 overflow-y-auto px-5 pb-5">
          <RuleForm
            key={workspace.id}
            workspace={workspace}
            today={today}
            onSave={onSaveRule}
          />
          <CustomList
            customs={customs}
            onAdd={onAddCustom}
            onUpdate={onUpdateCustom}
            onDelete={onDeleteCustom}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RuleForm({
  workspace,
  today,
  onSave,
}: {
  workspace: Workspace;
  today: string;
  onSave: (rule: PeriodRule) => Promise<void>;
}) {
  const current = workspace.periodRule;
  const [kind, setKind] = useState<PeriodKind>(current.kind);
  const [sprintDays, setSprintDays] = useState(current.sprintDays);
  const [sprintStart, setSprintStart] = useState(current.sprintStart ?? today);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    setSaving(true);
    try {
      await onSave({
        kind,
        sprintDays,
        sprintStart: kind === "sprint" ? sprintStart : current.sprintStart,
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="period-rule" className="space-y-3">
      <h3
        id="period-rule"
        className="text-xs font-medium tracking-wide text-faint uppercase"
      >
        Repeats
      </h3>
      <div role="radiogroup" aria-label="Period type" className="flex gap-2">
        {PERIOD_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "h-8 flex-1 rounded-md border px-3 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none",
              kind === k
                ? "border-primary bg-surface-3 text-foreground"
                : "border-border-strong bg-surface-2 text-muted-foreground hover:bg-surface-3",
            )}
          >
            {PERIOD_KIND_LABEL[k]}
          </button>
        ))}
      </div>

      {kind === "sprint" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Sprint length (days)
            <input
              type="number"
              min={SPRINT_DAYS_MIN}
              max={SPRINT_DAYS_MAX}
              value={sprintDays}
              onChange={(e) => setSprintDays(Number(e.target.value))}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Sprint 1 starts
            <input
              type="date"
              value={sprintStart}
              onChange={(e) => setSprintStart(e.target.value)}
              className={field}
            />
          </label>
        </div>
      )}

      <p className="text-xs text-faint">
        {kind === "month" && "A period for every calendar month."}
        {kind === "quarter" && "A period for every calendar quarter."}
        {kind === "sprint" &&
          `Sprints of ${sprintDays} days, repeating from the start date.`}
      </p>

      {error && (
        <p role="alert" className="text-xs text-[#f07590]">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={save} disabled={saving}>
          Save repeats
        </Button>
      </div>
    </section>
  );
}

function CustomList({
  customs,
  onAdd,
  onUpdate,
  onDelete,
}: {
  customs: CustomPeriod[];
  onAdd: (input: Omit<CustomPeriod, "id">) => Promise<void>;
  onUpdate: (id: string, input: Omit<CustomPeriod, "id">) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState({ name: "", startDate: "", endDate: "" });
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section aria-labelledby="custom-periods" className="space-y-3">
      <h3
        id="custom-periods"
        className="text-xs font-medium tracking-wide text-faint uppercase"
      >
        Custom periods
      </h3>
      {customs.length === 0 && (
        <p className="text-xs text-faint">
          None yet. Add a fixed date range below.
        </p>
      )}
      <ul className="space-y-2">
        {customs.map((c) => (
          <CustomRow
            key={c.id}
            period={c}
            onSave={(input) => run(() => onUpdate(c.id, input))}
            onDelete={() => run(() => onDelete(c.id))}
          />
        ))}
      </ul>

      <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2 border-t border-border pt-3">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Name
          <input
            value={draft.name}
            maxLength={60}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Launch push"
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          From
          <input
            type="date"
            value={draft.startDate}
            onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          To
          <input
            type="date"
            value={draft.endDate}
            onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
            className={field}
          />
        </label>
      </div>
      <div className="flex items-center justify-between gap-2">
        {error ? (
          <span
            role="alert"
            className="min-w-0 truncate text-xs text-[#f07590]"
          >
            {error}
          </span>
        ) : (
          <span />
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!draft.name.trim() || !draft.startDate || !draft.endDate}
          onClick={() =>
            run(async () => {
              await onAdd({
                name: draft.name.trim(),
                startDate: draft.startDate,
                endDate: draft.endDate,
              });
              setDraft({ name: "", startDate: "", endDate: "" });
            })
          }
        >
          <Plus />
          Add period
        </Button>
      </div>
    </section>
  );
}

function CustomRow({
  period,
  onSave,
  onDelete,
}: {
  period: CustomPeriod;
  onSave: (input: Omit<CustomPeriod, "id">) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(period.name);
  const [startDate, setStartDate] = useState(period.startDate);
  const [endDate, setEndDate] = useState(period.endDate);
  const changed =
    name !== period.name ||
    startDate !== period.startDate ||
    endDate !== period.endDate;

  return (
    <li className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-2">
      <input
        aria-label="Period name"
        value={name}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        className={field}
      />
      <input
        aria-label="Period start"
        type="date"
        value={startDate}
        onChange={(e) => setStartDate(e.target.value)}
        className={field}
      />
      <input
        aria-label="Period end"
        type="date"
        value={endDate}
        onChange={(e) => setEndDate(e.target.value)}
        className={field}
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={!changed}
        onClick={() => onSave({ name: name.trim(), startDate, endDate })}
      >
        Save
      </Button>
      <button
        type="button"
        aria-label={`Delete ${period.name}`}
        onClick={onDelete}
        className="grid size-8 place-items-center rounded-md text-faint hover:text-[#f07590] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}
