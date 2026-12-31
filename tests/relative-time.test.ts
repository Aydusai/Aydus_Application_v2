import { describe, expect, it } from "vitest";
import { editedAgo } from "@/lib/relative-time";

// 31 Dec 2026, 18:00 IST
const now = new Date("2026-12-31T12:30:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

describe("editedAgo", () => {
  it.each([
    [0, "just now"], [30_000, "just now"], [MIN, "1 min ago"], [5 * MIN, "5 min ago"], [59 * MIN, "59 min ago"],
    [HOUR, "1 hour ago"], [3 * HOUR, "3 hours ago"], [23 * HOUR, "23 hours ago"],
    [DAY, "yesterday"], [2 * DAY, "2 days ago"], [6 * DAY, "6 days ago"], [7 * DAY, "24 Dec"],
  ])("%i ms ago reads %s", (ms, label) => expect(editedAgo(ago(ms), now)).toBe(label));

  it("counts calendar days in IST", () => {
    // 30 Dec 00:10 IST is yesterday; 29 Dec 23:50 IST, twenty minutes earlier, is two days back.
    expect(editedAgo(new Date("2026-12-29T18:40:00Z"), now)).toBe("yesterday");
    expect(editedAgo(new Date("2026-12-29T18:20:00Z"), now)).toBe("2 days ago");
  });

  it("adds the year for older dates", () => {
    expect(editedAgo(new Date("2025-11-12T06:00:00Z"), now)).toBe("12 Nov 2025");
    expect(editedAgo("2026-11-12T06:00:00Z", now)).toBe("12 Nov");
  });

  it("never reads a future time as negative", () => expect(editedAgo(new Date(now.getTime() + 5 * MIN), now)).toBe("just now"));
});
