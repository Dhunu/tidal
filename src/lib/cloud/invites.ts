import { newSessionToken } from "@/lib/cloud/auth";
/** A predefined role id ("member") or a custom role id. */
export type Role = string;

const INVITE_DAYS = 7;
export function inviteExpiresAt(now: Date): Date {
  return new Date(now.getTime() + INVITE_DAYS * 24 * 60 * 60 * 1000);
}

/** Same generator as session tokens. Only hashToken(token) is stored. */
export const newInviteToken = newSessionToken;

export function inviteStatus(invite: { expiresAt: Date; usedAt: Date | null }, now: Date): "ok" | "used" | "expired" {
  if (invite.usedAt) return "used";
  if (now.getTime() >= invite.expiresAt.getTime()) return "expired";
  return "ok";
}
