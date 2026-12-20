import type { Priority, Status } from "@/lib/model";
import { cn } from "@/lib/utils";

/** Linear-style status glyphs: dashed ring, half-filled, paused, filled. */
export function StatusIcon({
  status,
  className,
}: {
  status: Status;
  className?: string;
}) {
  const base = cn("size-3.5 shrink-0", className);
  switch (status) {
    case "todo":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="#8a8f98"
            strokeWidth="1.4"
            strokeDasharray="2.4 2.2"
          />
        </svg>
      );
    case "doing":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="#f2b24c"
            strokeWidth="1.4"
          />
          <path d="M7 1.5a5.5 5.5 0 0 1 0 11z" fill="#f2b24c" />
        </svg>
      );
    case "review":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="#5cb8f5"
            strokeWidth="1.4"
          />
          <path d="M7 1.5a5.5 5.5 0 0 0 0 11z" fill="#5cb8f5" />
        </svg>
      );
    case "devdone":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle cx="7" cy="7" r="5.5" fill="#8fd17a" />
        </svg>
      );
    case "qa":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="#4fd1e0"
            strokeWidth="1.4"
          />
          <circle cx="7" cy="7" r="2" fill="#4fd1e0" />
        </svg>
      );
    case "hold":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle
            cx="7"
            cy="7"
            r="5.5"
            fill="none"
            stroke="#c297f5"
            strokeWidth="1.4"
          />
          <path
            d="M5.6 4.8v4.4M8.4 4.8v4.4"
            stroke="#c297f5"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case "done":
      return (
        <svg viewBox="0 0 14 14" className={base} aria-hidden>
          <circle cx="7" cy="7" r="6" fill="#5e6ad2" />
          <path
            d="M4.3 7.2l1.8 1.8 3.6-3.7"
            fill="none"
            stroke="#fff"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

/** Priority: signal bars (low to high) or a red alert square for urgent. */
export function PriorityIcon({
  priority,
  className,
}: {
  priority: Priority;
  className?: string;
}) {
  const base = cn("size-3.5 shrink-0", className);
  if (priority === "urgent") {
    return (
      <svg
        viewBox="0 0 14 14"
        className={base}
        aria-label="Urgent priority"
        role="img"
      >
        <rect x="1" y="1" width="12" height="12" rx="3" fill="#e5484d" />
        <rect
          x="6.25"
          y="3.5"
          width="1.5"
          height="4.6"
          rx="0.75"
          fill="#08090a"
        />
        <rect
          x="6.25"
          y="9.2"
          width="1.5"
          height="1.5"
          rx="0.75"
          fill="#08090a"
        />
      </svg>
    );
  }
  const lit = { low: 1, medium: 2, high: 3 }[priority];
  const label = { low: "Low", medium: "Medium", high: "High" }[priority];
  const heights = [4, 7.5, 11];
  return (
    <svg
      viewBox="0 0 14 14"
      className={base}
      aria-label={`${label} priority`}
      role="img"
    >
      {heights.map((h, i) => (
        <rect
          key={i}
          x={1 + i * 4.3}
          y={12 - h}
          width="2.6"
          height={h}
          rx="0.8"
          fill={i < lit ? "#ededef" : "#3b3e45"}
        />
      ))}
    </svg>
  );
}
