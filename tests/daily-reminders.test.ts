import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/core", () => ({}));
vi.mock("@/lib/leave-wfh-decide", () => ({ LEAVE_TYPE_LABEL: {} }));
import { dueKind, istClock, slackEscape } from "@/lib/daily-reminders";

const ist = (time: string) => new Date(`2026-12-30T${time}:00+05:30`);

describe("daily reminders", () => {
  it("are due at 11am, 6pm and 8pm India time, for an hour each", () => {
    expect(dueKind(ist("10:59"))).toBeNull();
    expect(dueKind(ist("11:00"))).toBe("approvals-am");
    expect(dueKind(ist("11:59"))).toBe("approvals-am");
    expect(dueKind(ist("12:00"))).toBeNull();
    expect(dueKind(ist("18:00"))).toBe("status");
    expect(dueKind(ist("19:30"))).toBeNull();
    expect(dueKind(ist("20:00"))).toBe("approvals-pm");
    expect(dueKind(ist("21:00"))).toBeNull();
  });

  it("use India's date, not UTC's", () => {
    expect(istClock(ist("00:30")).day.toISOString()).toBe("2026-12-30T00:00:00.000Z");
    expect(istClock(ist("23:59")).day.toISOString()).toBe("2026-12-30T00:00:00.000Z");
  });

  it("escape Slack markup in names", () => {
    expect(slackEscape("<!channel> A&B")).toBe("&lt;!channel&gt; A&amp;B");
  });
});
