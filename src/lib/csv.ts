import {
  isIsoDate,
  type Priority,
  type Project,
  type Status,
  type TaskPayload,
} from "@/lib/model";

/** RFC 4180-style parsing: quoted fields, doubled quotes, commas or semicolons, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const delimiter = detectDelimiter(text);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row); // blank rows stay, so row numbers match the sheet's lines
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

/** Sheets export with semicolons in some locales. Pick whichever separator the header row uses more.  */
function detectDelimiter(text: string): "," | ";" {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  return header.split(";").length > header.split(",").length ? ";" : ",";
}

/** Column names other tools use, normalised to lower case with spaces, underscores and dashes folded to spaces. */
const FIELD_ALIASES: Record<string, string[]> = {
  title: [
    "title",
    "name",
    "task",
    "task name",
    "summary",
    "subject",
    "item",
    "card name",
    "issue title",
    "work item title",
  ],
  externalId: [
    "external id",
    "id",
    "task id",
    "issue key",
    "key",
    "issue id",
    "ticket",
    "ticket id",
    "item id",
    "identifier",
  ],
  status: [
    "status",
    "state",
    "column",
    "section",
    "section/column",
    "section column",
    "stage",
    "board status",
    "task status",
  ],
  priority: ["priority", "importance", "severity"],
  due: ["due", "due date", "deadline", "due on", "target date"],
  project: ["project", "list", "folder", "board", "project name", "epic"],
  start: ["start", "start date", "starts", "begin", "begin date", "from"],
  end: ["end", "end date", "finish", "finish date", "ends", "to"],
  notes: ["notes", "description", "details", "body", "note", "comments"],
};

const STATUS_SYNONYMS: Record<string, Status> = {
  todo: "todo",
  "to do": "todo",
  backlog: "todo",
  open: "todo",
  new: "todo",
  "not started": "todo",
  ready: "todo",
  doing: "doing",
  "in progress": "doing",
  "in development": "doing",
  active: "doing",
  started: "doing",
  review: "review",
  "design review": "review",
  "in review": "review",
  "code review": "review",
  devdone: "devdone",
  "dev done": "devdone",
  qa: "qa",
  testing: "qa",
  "in qa": "qa",
  "ready for qa": "qa",
  hold: "hold",
  blocked: "hold",
  "on hold": "hold",
  paused: "hold",
  waiting: "hold",
  done: "done",
  complete: "done",
  completed: "done",
  closed: "done",
  resolved: "done",
  finished: "done",
};

const PRIORITY_SYNONYMS: Record<string, Priority> = {
  urgent: "urgent",
  critical: "urgent",
  blocker: "urgent",
  highest: "urgent",
  p0: "urgent",
  p1: "urgent",
  high: "high",
  major: "high",
  p2: "high",
  medium: "medium",
  normal: "medium",
  moderate: "medium",
  p3: "medium",
  low: "low",
  minor: "low",
  lowest: "low",
  trivial: "low",
  none: "low",
  p4: "low",
};

/** Maps a header to one of our fields, or null. Exact matches only, so "Due date" never grabs "Created date". */
function fieldFor(header: string): string | null {
  const key = header
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
  for (const [field, names] of Object.entries(FIELD_ALIASES))
    if (names.includes(key)) return field;
  return null;
}

/** "2026-03-05", "2026-03-05T10:00:00Z" and "2026/03/05" become YYYY-MM-DD. Anything else (e.g. 05/03/2026) is ambiguous and stays null. */
function normaliseDate(raw: string): string | null {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:$|[T ])/.exec(raw.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  return isIsoDate(date) ? date : null;
}

export type ImportPreview = {
  tasks: ImportTask[];
  /** Human-readable problems: rows skipped, or values that fell back to a default. */
  problems: string[];
  /** Which header columns were used for a field and which were ignored, so the user can see what was read. */
  columns: { used: string[]; ignored: string[] };
};

/** A task payload plus the id it had in the source tool (empty when the sheet has none). */
export type ImportTask = TaskPayload & { externalId: string | null };

/** Turns a sheet exported from any tool into task payloads. Unknown projects become "No project"; unknown statuses become Todo. */
export function csvToTasks(text: string, projects: Project[]): ImportPreview {
  const rows = parseCsv(text);
  const problems: string[] = [];
  const empty = { used: [] as string[], ignored: [] as string[] };
  const headerAt = rows.findIndex((r) => r.some((c) => c.trim() !== ""));
  if (headerAt === -1)
    return {
      tasks: [],
      problems: ["Nothing to import: paste a CSV with a header row."],
      columns: empty,
    };
  const header = rows[headerAt];
  const body = rows.slice(headerAt + 1);

  const column = header.map((h) => fieldFor(h));
  if (!column.includes("title")) {
    return {
      tasks: [],
      problems: [
        "The header row needs a title column (Title, Name, Task, Summary or Subject).",
      ],
      columns: empty,
    };
  }
  const columns = {
    used: header.filter((_, i) => column[i] !== null),
    ignored: header.filter((h, i) => column[i] === null && h.trim() !== ""),
  };

  const projectByName = new Map(
    projects.map((p) => [p.name.toLowerCase(), p.id]),
  );

  const tasks: ImportTask[] = [];
  body.forEach((cells, index) => {
    if (cells.every((c) => c.trim() === "")) return; // blank lines are not rows
    const line = headerAt + index + 2; // physical line in the pasted text
    const get = (key: string) => {
      const at = column.indexOf(key);
      return at === -1 ? "" : (cells[at] ?? "").trim();
    };
    const title = get("title");
    if (!title) {
      problems.push(`Line ${line}: no title, skipped.`);
      return;
    }

    const rawStatus = get("status");
    let status: Status = "todo";
    if (rawStatus) {
      const found = STATUS_SYNONYMS[rawStatus.toLowerCase()];
      if (found) status = found;
      else
        problems.push(
          `Line ${line}: unknown status "${rawStatus}", used Todo.`,
        );
    }

    const rawPriority = get("priority");
    let priority: Priority = "medium";
    if (rawPriority) {
      const found = PRIORITY_SYNONYMS[rawPriority.toLowerCase()];
      if (found) priority = found;
      else
        problems.push(
          `Line ${line}: unknown priority "${rawPriority}", used Medium.`,
        );
    }

    const due = get("due");
    let dueDate: string | null = null;
    if (due) {
      dueDate = normaliseDate(due);
      if (!dueDate)
        problems.push(
          `Line ${line}: due date "${due}" is not YYYY-MM-DD, left empty.`,
        );
    }

    // Start defaults to the due date, else today. End defaults to the start. A bad date is reported and replaced.
    const today = new Date().toISOString().slice(0, 10);
    const rawStart = get("start");
    let startDate = dueDate ?? today;
    if (rawStart) {
      const parsed = normaliseDate(rawStart);
      if (parsed) startDate = parsed;
      else
        problems.push(
          `Line ${line}: start date "${rawStart}" is not YYYY-MM-DD, used ${startDate}.`,
        );
    }
    const rawEnd = get("end");
    let endDate = startDate;
    if (rawEnd) {
      const parsed = normaliseDate(rawEnd);
      if (parsed && parsed >= startDate) endDate = parsed;
      else
        problems.push(
          `Line ${line}: end date "${rawEnd}" is not a date on or after the start, used ${endDate}.`,
        );
    }

    const projectName = get("project");
    let projectId: string | null = null;
    if (projectName) {
      projectId = projectByName.get(projectName.toLowerCase()) ?? null;
      if (!projectId)
        problems.push(
          `Line ${line}: no project named "${projectName}", left unassigned.`,
        );
    }

    tasks.push({
      externalId: get("externalId").slice(0, 200) || null,
      title: title.slice(0, 200),
      notes: get("notes").slice(0, 5000),
      projectId,
      status,
      priority,
      dueDate,
      startDate,
      endDate,
    });
  });

  return { tasks, problems, columns };
}
