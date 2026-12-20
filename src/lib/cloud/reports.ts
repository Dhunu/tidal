import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import type { ReportReason } from "@/lib/model";
import { requireSuperAdmin, setAccountStatus } from "@/lib/cloud/admin";
import { AuthError, type AccountStatus } from "@/lib/cloud/service";

/** Reports about comments. The admin reads the text as it was when reported, so editing or deleting it does not hide the evidence. */

export type ReportStatus = "open" | "dismissed" | "actioned";
export type ReportRow = {
  id: string; status: ReportStatus; source: "member" | "ai"; reason: ReportReason; note: string;
  orgName: string; commentBody: string; authorId: string; authorName: string;
  reporterName: string | null; createdAt: string; resolution: string | null;
};
export type ReportDoc = {
  _id: string; status: ReportStatus; source: "member" | "ai"; reason: ReportReason; note: string;
  orgId: string; commentId: string; taskId: string; authorId: string; body: string;
  reporterId: string | null; createdAt: Date; resolvedAt: Date | null; resolvedBy: string | null; resolution: string | null;
};

/** Stores a report about a comment. One open report per reporter and comment, so a double click adds nothing. */
export async function insertReport(
  db: Db,
  input: Omit<ReportDoc, "_id" | "status" | "createdAt" | "resolvedAt" | "resolvedBy" | "resolution">,
): Promise<string> {
  if (input.reporterId) {
    const existing = await db.collection<ReportDoc>("reports").findOne({ commentId: input.commentId, reporterId: input.reporterId, status: "open" });
    if (existing) return existing._id;
  }
  const id = randomUUID();
  await db.collection<ReportDoc>("reports").insertOne({
    ...input, _id: id, status: "open", createdAt: new Date(), resolvedAt: null, resolvedBy: null, resolution: null,
  });
  return id;
}

export async function listReports(db: Db, status: ReportStatus = "open", limit = 100): Promise<ReportRow[]> {
  const rows = await db.collection<ReportDoc>("reports").find({ status }).sort({ createdAt: -1 }).limit(limit).toArray();
  const userIds = [...new Set(rows.flatMap((r) => [r.authorId, r.reporterId].filter((x): x is string => !!x)))];
  const orgIds = [...new Set(rows.map((r) => r.orgId))];
  const [users, orgs] = await Promise.all([
    userIds.length ? db.collection<{ _id: string; name: string }>("users").find({ _id: { $in: userIds } }).toArray() : [],
    orgIds.length ? db.collection<{ _id: string; name: string }>("orgs").find({ _id: { $in: orgIds } }).toArray() : [],
  ]);
  const names = new Map(users.map((u) => [u._id, u.name]));
  const orgNames = new Map(orgs.map((o) => [o._id, o.name]));
  return rows.map((r) => ({
    id: r._id, status: r.status, source: r.source, reason: r.reason, note: r.note,
    orgName: orgNames.get(r.orgId) ?? "Unknown", commentBody: r.body,
    authorId: r.authorId, authorName: names.get(r.authorId) ?? "Deleted account",
    reporterName: r.reporterId ? names.get(r.reporterId) ?? "Deleted account" : null,
    createdAt: new Date(r.createdAt).toISOString(), resolution: r.resolution,
  }));
}

export type ReportAction = "dismiss" | "suspend" | "ban";

/** Dismiss a report, or suspend or ban the author. Suspend and ban go through the account rules, so they are audited and end sessions. */
export async function resolveReport(
  db: Db, actor: { userId: string; superAdmin: boolean }, reportId: string, action: ReportAction,
): Promise<void> {
  requireSuperAdmin(actor);
  const reports = db.collection<ReportDoc>("reports");
  const report = await reports.findOne({ _id: reportId });
  if (!report) throw new AuthError("Report not found.", 404);
  if (report.status !== "open") throw new AuthError("This report is already closed.", 409);

  if (action !== "dismiss") {
    const status: AccountStatus = action === "suspend" ? "suspended" : "banned";
    await setAccountStatus(db, actor, report.authorId, status, `Reported comment (${report.reason}): ${report.note || "no note"}`);
  }
  const resolution = action === "dismiss" ? "dismissed" : `${action === "suspend" ? "suspended" : "banned"} the author`;
  await reports.updateOne(
    { _id: reportId, status: "open" },
    { $set: { status: action === "dismiss" ? "dismissed" : "actioned", resolvedAt: new Date(), resolvedBy: actor.userId, resolution } },
  );
}
