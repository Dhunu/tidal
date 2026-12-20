"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

export type FilterOption = {
  value: string;
  label: string;
  dot?: string;
  onEdit?: () => void;
};

/**
 * A toolbar filter where any number of options can be ticked. Nothing ticked means "all".
 * Closes on an outside click or Escape.
 */
export function MultiFilter({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const names = selected.map(
    (v) => options.find((o) => o.value === v)?.label ?? v,
  );
  const summary =
    names.length === 0
      ? "All"
      : names.length <= 2
        ? names.join(", ")
        : `${names.length} selected`;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-7 max-w-56 items-center gap-1.5 rounded-md border bg-surface px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary",
          selected.length > 0 ? "border-primary/60" : "border-border",
        )}
      >
        <span className="shrink-0 text-muted-foreground">{label}</span>
        <span className="min-w-0 truncate">{summary}</span>
        <ChevronDown className="size-3 shrink-0 text-faint" aria-hidden />
      </button>

      {open && (
        <div
          role="group"
          aria-label={label}
          className="absolute right-0 z-20 mt-1 max-h-80 min-w-52 overflow-y-auto rounded-md border border-border-strong bg-surface-2 p-1"
        >
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mb-1 w-full rounded px-2 py-1 text-left text-xs text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
            >
              Clear
            </button>
          )}
          {options.map((o) => (
            <div
              key={o.value}
              className="group flex items-center gap-1 rounded hover:bg-white/[0.05]"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-1.5 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={selected.includes(o.value)}
                  onChange={() =>
                    onChange(
                      selected.includes(o.value)
                        ? selected.filter((v) => v !== o.value)
                        : [...selected, o.value],
                    )
                  }
                  className="accent-primary"
                />
                {o.dot && (
                  <span
                    className={cn("size-2 shrink-0 rounded-[3px]", o.dot)}
                    aria-hidden
                  />
                )}
                <span className="min-w-0 truncate">{o.label}</span>
              </label>
              {o.onEdit && (
                <button
                  type="button"
                  aria-label={`Edit ${o.label}`}
                  onClick={o.onEdit}
                  className="mr-1 grid size-5 shrink-0 place-items-center rounded text-faint opacity-0 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <Pencil className="size-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
