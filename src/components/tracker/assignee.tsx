import { cn } from "@/lib/utils";

export type Person = { id: string; name: string };

/** Shows who a ticket is assigned to, or "Unassigned" in a faint colour. */
export function AssigneeChip({ name, className }: { name: string | null; className?: string }) {
  if (!name) return <span className={cn("truncate text-faint", className)}>Unassigned</span>;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-full bg-surface-3 text-[9px] font-medium text-foreground">
        {initials}
      </span>
      <span className="truncate">{name}</span>
    </span>
  );
}
