// Daily reminders, by email and Slack:
//   6pm  - anyone who hasn't marked office, WFH or leave for today
//   11am and 8pm - managers with leave or WFH requests still waiting
//
// The Slack relay calls /api/cron/reminders every minute. Which reminder is
// due, and who gets it, is decided here.

import { prisma } from "@/lib/prisma";
import { fmtDate, sendPendingApprovalsEmail, sendStatusReminderEmail } from "@/lib/core";
import { IST_OFFSET_MINUTES, toISODate } from "@/lib/attendance-leave";
import { isWorkingDay, publicHolidaySet, type LeaveType } from "@/lib/leave-engine";
import { LEAVE_TYPE_LABEL } from "@/lib/leave-wfh-decide";
import { sendSlackDms, type SlackDm } from "@/lib/slack-relay";
import { isSaturday } from "@/lib/team-board";
import { dayLabel } from "@/lib/work-today";

/** Off until someone has checked the preview (?dry=1&kind=...). Flip to true to start sending. */
export const REMINDERS_ENABLED = false;

export type ReminderKind = "status" | "approvals-am" | "approvals-pm";

/** India time, 24h clock. */
export const SCHEDULE: { kind: ReminderKind; hour: number }[] = [
  { kind: "approvals-am", hour: 11 },
  { kind: "status", hour: 18 },
  { kind: "approvals-pm", hour: 20 },
];

/** After a restart or an outage, a reminder still goes out if it's under an hour late. */
const GRACE_MINUTES = 60;

const BASE_URL = (process.env.AUTH_URL || process.env.NEXTAUTH_URL || "https://team.aydus.co").replace(/\/+$/, "");
const HIDDEN_EMAILS = new Set(["hi@aydus.co"]);

/** Today in India as UTC midnight (how dates are stored), and minutes since midnight there. */
export function istClock(now: Date): { day: Date; minutes: number } {
  const t = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
  return {
    day: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())),
    minutes: t.getUTCHours() * 60 + t.getUTCMinutes(),
  };
}

export function dueKind(now: Date): ReminderKind | null {
  const { minutes } = istClock(now);
  return SCHEDULE.find((s) => minutes >= s.hour * 60 && minutes < s.hour * 60 + GRACE_MINUTES)?.kind ?? null;
}

/** Slack reads &, < and > as markup, so names and text from people are escaped. */
export const slackEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Person = { id: string; name: string | null; email: string };

/** Active office staff with nothing on record for the day: no answer, no request (pending counts), no clock-in or door swipe. */
export async function peopleWithoutStatus(day: Date): Promise<Person[]> {
  if (isSaturday(toISODate(day))) return []; // work from home by default, nothing to mark
  if (!isWorkingDay(day, await publicHolidaySet())) return [];
  const covers = { startDate: { lte: day }, endDate: { gte: day } };
  const people = await prisma.user.findMany({
    where: {
      status: "ACTIVE",
      userType: "EMPLOYEE",
      deletedAt: null,
      workMode: { not: "REMOTE" },
      role: { name: { not: "SUPER_ADMIN" } },
      OR: [{ joinDate: null }, { joinDate: { lte: day } }],
      workDayAnswers: { none: { date: day } },
      attendanceEvents: { none: { date: day, deletedAt: null } },
      leaveWfhRequests: { none: { ...covers, status: { in: ["PENDING", "APPROVED"] }, type: { not: "COMPOFF" } } },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true },
  });
  return people.filter((p) => !HIDDEN_EMAILS.has(p.email.toLowerCase()));
}

export type ManagerQueue = { manager: Person; requests: { who: string; summary: string }[] };

/** Every manager with pending requests, oldest first, plus requests nobody can decide because there's no active manager. */
export async function pendingByManager(): Promise<{ queues: ManagerQueue[]; unassigned: string[] }> {
  const rows = await prisma.leaveWfhRequest.findMany({
    where: { status: "PENDING", user: { status: "ACTIVE", deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: {
      type: true, startDate: true, endDate: true,
      user: { select: { name: true, email: true, managerId: true, managers: { select: { managerId: true } } } },
    },
  });
  const idsOf = (u: (typeof rows)[number]["user"]) => [...new Set([...(u.managerId ? [u.managerId] : []), ...u.managers.map((m) => m.managerId)])];
  const managers = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.flatMap((r) => idsOf(r.user)))] }, status: "ACTIVE", deletedAt: null },
    select: { id: true, name: true, email: true },
  });
  const queues = new Map<string, ManagerQueue>(managers.map((m) => [m.id, { manager: m, requests: [] }]));
  const unassigned: string[] = [];
  for (const r of rows) {
    const who = r.user.name?.trim() || r.user.email;
    const dates = r.startDate.getTime() === r.endDate.getTime() ? fmtDate(r.startDate) : `${fmtDate(r.startDate)} to ${fmtDate(r.endDate)}`;
    const item = { who, summary: `${LEAVE_TYPE_LABEL[r.type as LeaveType] ?? "Leave"}, ${dates}` };
    const mine = idsOf(r.user).filter((id) => queues.has(id));
    if (mine.length === 0) unassigned.push(`${who}: ${item.summary}`);
    for (const id of mine) queues.get(id)!.requests.push(item);
  }
  return { queues: [...queues.values()], unassigned };
}

export type ReminderResult = {
  kind: ReminderKind | null;
  /** People reminded (or, in a preview, who would be). */
  sent: number;
  recipients: string[];
  slackFailed: string[];
  unassigned: string[];
  note?: string;
};

const nothing = (kind: ReminderKind | null, note: string): ReminderResult => ({ kind, sent: 0, recipients: [], slackFailed: [], unassigned: [], note });

/** Only the caller that creates the row may send, so two overlapping runs can't both remind people. */
async function claim(kind: ReminderKind, day: Date): Promise<boolean> {
  const res = await prisma.reminderRun.createMany({ data: [{ id: `${kind}:${toISODate(day)}` }], skipDuplicates: true });
  return res.count === 1;
}

/** `preview` works at any time, sends nothing and records nothing. */
export async function runReminders(opts: { now?: Date; preview?: ReminderKind } = {}): Promise<ReminderResult> {
  const now = opts.now ?? new Date();
  const { day } = istClock(now);
  const kind = opts.preview ?? dueKind(now);
  if (!kind) return nothing(null, "nothing due");
  if (!opts.preview) {
    if (!REMINDERS_ENABLED) return nothing(kind, "reminders are switched off");
    if (!(await claim(kind, day))) return nothing(kind, "already sent");
  }

  const dms: SlackDm[] = [];
  const emails: (() => Promise<void>)[] = [];
  const recipients: string[] = [];
  let unassigned: string[] = [];

  if (kind === "status") {
    const dateLabel = dayLabel(day);
    for (const p of await peopleWithoutStatus(day)) {
      recipients.push(p.email);
      emails.push(() => sendStatusReminderEmail({ to: p.email, name: p.name, dateLabel }));
      dms.push({
        email: p.email,
        text: `You haven't marked your status for *${dateLabel}* yet. Please choose office or work from home, or apply for leave if you were off.`,
        button: { label: "Mark my status", url: `${BASE_URL}/dashboard` },
      });
    }
  } else {
    const pending = await pendingByManager();
    unassigned = pending.unassigned;
    for (const { manager, requests } of pending.queues) {
      if (requests.length === 0) continue;
      recipients.push(manager.email);
      emails.push(() => sendPendingApprovalsEmail({ to: manager.email, name: manager.name, requests }));
      const shown = requests.slice(0, 15).map((r) => `• *${slackEscape(r.who)}*: ${slackEscape(r.summary)}`);
      if (requests.length > 15) shown.push(`and ${requests.length - 15} more`);
      dms.push({
        email: manager.email,
        text: `*${requests.length} request${requests.length === 1 ? "" : "s"} waiting for you*\n${shown.join("\n")}`,
        button: { label: "Review requests", url: `${BASE_URL}/attendance` },
      });
    }
  }

  if (opts.preview) return { kind, sent: 0, recipients, slackFailed: [], unassigned, note: "preview, nothing sent" };

  // Email and Slack are independent: one failing doesn't stop the other.
  const [slack] = await Promise.all([sendSlackDms(dms), Promise.allSettled(emails.map((send) => send()))]);
  if (slack.failed.length) console.warn(`[reminders] ${kind}: no Slack DM for ${slack.failed.join(", ")}`);
  if (unassigned.length) console.warn(`[reminders] ${unassigned.length} pending request(s) have no active manager`);
  return { kind, sent: recipients.length, recipients, slackFailed: slack.failed, unassigned };
}
