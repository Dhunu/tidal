"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { Task } from "@/lib/model";
import { STATUS_META } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { StatusIcon } from "./icons";

export type PaletteAction = { id: string; label: string; run: () => void };

type Item = {
  key: string;
  label: string;
  hint?: string;
  status?: Task["status"];
  run: () => void;
};

/** Cmd+K (Ctrl+K): run an action or jump to a task, from the keyboard. */
export function CommandPalette({
  tasks,
  actions,
  onOpenTask,
}: {
  tasks: Task[];
  actions: PaletteAction[];
  onOpenTask: (task: Task) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const acts: Item[] = actions
      .filter((a) => !q || a.label.toLowerCase().includes(q))
      .map((a) => ({
        key: `a:${a.id}`,
        label: a.label,
        hint: "Action",
        run: a.run,
      }));
    const found: Item[] = q
      ? tasks
          .filter((t) => t.title.toLowerCase().includes(q))
          .slice(0, 12)
          .map((t) => ({
            key: `t:${t.id}`,
            label: t.title,
            hint: STATUS_META[t.status].label,
            status: t.status,
            run: () => onOpenTask(t),
          }))
      : [];
    return [...acts, ...found];
  }, [actions, tasks, query, onOpenTask]);

  const current = Math.min(index, Math.max(items.length - 1, 0));

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setIndex(0);
    }
  };

  const choose = (item: Item | undefined) => {
    if (!item) return;
    close(false);
    item.run();
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="top-[16%] w-[min(560px,calc(100vw-2rem))] max-w-none translate-y-0 gap-0 overflow-hidden rounded-xl border-border-strong bg-surface p-0 sm:max-w-none">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIndex((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(items[current]);
            }
          }}
          placeholder="Type a command or a task title…"
          aria-label="Command or task"
          aria-controls="palette-results"
          aria-activedescendant={
            items[current] ? `palette-${current}` : undefined
          }
          className="w-full border-b border-border bg-transparent px-4 py-3 text-[15px] text-foreground outline-none placeholder:text-faint"
        />
        <ul
          id="palette-results"
          role="listbox"
          className="max-h-80 overflow-y-auto p-1.5"
        >
          {items.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-faint">
              Nothing matches.
            </li>
          )}
          {items.map((item, i) => (
            <li
              key={item.key}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseEnter={() => setIndex(i)}
              onClick={() => choose(item)}
              className={cn(
                "flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px]",
                i === current
                  ? "bg-white/[0.07] text-foreground"
                  : "text-muted-foreground",
              )}
            >
              {item.status ? (
                <StatusIcon status={item.status} className="size-3.5" />
              ) : (
                <span className="size-3.5" aria-hidden />
              )}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.hint && (
                <span className="shrink-0 text-[11px] text-faint">
                  {item.hint}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-3 border-t border-border px-3 py-2 text-[11px] text-faint">
          <span>↑↓ move</span>
          <span>↵ run</span>
          <span>esc close</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
