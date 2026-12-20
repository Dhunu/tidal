import { describe, expect, it } from "vitest";
import { csvToTasks, parseCsv } from "@/lib/csv";
import type { Project } from "@/lib/model";

const projects: Project[] = [{ id: "p-1", workspaceId: "w-1", name: "acme-v2", color: "violet" }];

describe("parseCsv", () => {
  it("keeps commas inside quotes and unescapes doubled quotes", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });
});

describe("csvToTasks", () => {
  it("needs a title column", () => {
    const result = csvToTasks("status,priority\ntodo,high", projects);
    expect(result.tasks).toEqual([]);
    expect(result.problems[0]).toMatch(/title/);
  });

  it("matches a project name ignoring case", () => {
    const { tasks, problems } = csvToTasks("title,project\nship it,ACME-V2", projects);
    expect(tasks[0].projectId).toBe("p-1");
    expect(problems).toEqual([]);
  });

  it("leaves an unknown project unassigned and says so", () => {
    const { tasks, problems } = csvToTasks("title,project\nship it,nowhere", projects);
    expect(tasks[0].projectId).toBeNull();
    expect(problems[0]).toMatch(/no project named "nowhere"/);
  });

  it("falls back to Todo for an unknown status and empty for a bad due date", () => {
    const { tasks, problems } = csvToTasks("title,status,due\nx,blocked-ish,12/12/2026", projects);
    expect(tasks[0]).toMatchObject({ status: "todo", dueDate: null });
    expect(problems).toHaveLength(2);
  });

  it("skips a row with no title and names its line", () => {
    const { tasks, problems } = csvToTasks("title,status\nfirst,done\n,doing\nthird,todo", projects);
    expect(tasks.map((t) => t.title)).toEqual(["first", "third"]);
    expect(problems).toEqual(["Line 3: no title, skipped."]);
  });

  it("names the physical line even when blank lines come before it", () => {
    const { problems } = csvToTasks("title\nfirst\n\n,doing", projects);
    expect(problems).toEqual(["Line 4: no title, skipped."]);
  });

  it("drops fully blank lines without a problem", () => {
    const { tasks, problems } = csvToTasks("title\nfirst\n\nthird", projects);
    expect(tasks.map((t) => t.title)).toEqual(["first", "third"]);
    expect(problems).toEqual([]);
  });
});

describe("csvToTasks works with other tools' exports", () => {
  it("reads Jira-style headers and statuses", () => {
    const csv = "Summary,Issue key,Status,Priority,Due date\nLogin bug,PROJ-1,In Progress,Highest,2026-03-05";
    const { tasks, problems, columns } = csvToTasks(csv, projects);
    expect(problems).toEqual([]);
    expect(tasks[0]).toMatchObject({ title: "Login bug", status: "doing", priority: "urgent", dueDate: "2026-03-05" });
    expect(tasks[0].externalId).toBe("PROJ-1");
    expect(columns.used).toEqual(expect.arrayContaining(["Summary", "Issue key", "Status", "Priority", "Due date"]));
  });

  it("reads Asana-style headers and completed tasks", () => {
    const { tasks } = csvToTasks("Task Name,Section/Column,Notes\nWrite docs,Done,draft", projects);
    expect(tasks[0]).toMatchObject({ title: "Write docs", status: "done", notes: "draft" });
  });

  it("maps common status synonyms", () => {
    const rows = ["Backlog", "Open", "To Do", "Code Review", "Testing", "Blocked", "Closed", "Resolved"];
    const csv = ["title,status", ...rows.map((s, i) => `t${i},${s}`)].join("\n");
    const { tasks, problems } = csvToTasks(csv, projects);
    expect(tasks.map((t) => t.status)).toEqual(["todo", "todo", "todo", "review", "qa", "hold", "done", "done"]);
    expect(problems).toEqual([]);
  });

  it("maps priority synonyms and P-levels", () => {
    const rows = ["Critical", "P1", "Major", "P3", "Normal", "Minor", "Trivial", "None"];
    const csv = ["title,priority", ...rows.map((p, i) => `t${i},${p}`)].join("\n");
    const { tasks } = csvToTasks(csv, projects);
    expect(tasks.map((t) => t.priority)).toEqual(["urgent", "urgent", "high", "medium", "medium", "low", "low", "low"]);
  });

  it("keeps the date part of ISO timestamps and accepts slashed dates", () => {
    const csv = "title,due\na,2026-03-05T10:00:00Z\nb,2026/03/06\nc,05/03/2026";
    const { tasks, problems } = csvToTasks(csv, projects);
    expect(tasks.map((t) => t.dueDate)).toEqual(["2026-03-05", "2026-03-06", null]);
    expect(problems).toEqual(['Line 4: due date "05/03/2026" is not YYYY-MM-DD, left empty.']);
  });

  it("lists the columns it ignored", () => {
    const { columns } = csvToTasks("Title,Assignee,Labels\nx,me,bug", projects);
    expect(columns.ignored).toEqual(["Assignee", "Labels"]);
  });
});
