import { describe, it, expect } from "vitest";
import { cellFor, boardDays, mondayOf, isSunday, leaveStatus, withTapsCell } from "@/lib/team-board";

describe("team board", () => {
  const base = { workMode: "OFFICE", holiday: null, requests: [] as { type: string; status: string; start: string; end: string }[] };

  it("shows Sundays as off and holidays as holidays", () => {
    expect(isSunday("2026-12-27")).toBe(true);
    expect(cellFor({ ...base, day: "2026-12-27" }).status).toBe("OFF");
    expect(cellFor({ ...base, day: "2026-12-25", holiday: "Christmas" })).toEqual({ status: "HOLIDAY", pending: false, note: "Christmas" });
  });

  it("defaults to office, or remote for remote workers", () => {
    expect(cellFor({ ...base, day: "2026-12-28" }).status).toBe("OFFICE");
    expect(cellFor({ ...base, day: "2026-12-28", workMode: "REMOTE" }).status).toBe("REMOTE");
    expect(cellFor({ ...base, day: "2026-12-26", workMode: "REMOTE" }).status).toBe("REMOTE"); // Saturday too
  });

  it("shows leave and WFH inside their dates; menstrual leave as sick leave", () => {
    const req = (type: string, status = "APPROVED") => [{ type, status, start: "2026-12-23", end: "2026-12-24" }];
    expect(cellFor({ ...base, day: "2026-12-23", requests: req("EL") }).status).toBe("EL");
    expect(cellFor({ ...base, day: "2026-12-24", requests: req("ML") }).status).toBe("SL");
    expect(cellFor({ ...base, day: "2026-12-24", requests: req("WFH") }).status).toBe("WFH");
    expect(cellFor({ ...base, day: "2026-12-25", requests: req("EL") }).status).toBe("OFFICE");
    expect(cellFor({ ...base, day: "2026-12-23", requests: req("EL", "PENDING") })).toEqual({ status: "EL", pending: true });
    expect(cellFor({ ...base, day: "2026-12-23", requests: req("EL", "DENIED") }).status).toBe("OFFICE");
    expect(leaveStatus("COMPOFF")).toBeNull();
  });

  it("prefers approved leave over WFH and over anything pending; holidays beat leave", () => {
    const rs = [
      { type: "WFH", status: "APPROVED", start: "2026-12-28", end: "2026-12-30" },
      { type: "SL", status: "PENDING", start: "2026-12-29", end: "2026-12-29" },
      { type: "EL", status: "APPROVED", start: "2026-12-30", end: "2026-12-30" },
    ];
    expect(cellFor({ ...base, day: "2026-12-28", requests: rs }).status).toBe("WFH");
    // Approved WFH is the confirmed plan; the pending sick leave shows once it is approved.
    expect(cellFor({ ...base, day: "2026-12-29", requests: rs })).toEqual({ status: "WFH", pending: false });
    expect(cellFor({ ...base, day: "2026-12-29", requests: rs.slice(1) })).toEqual({ status: "SL", pending: true });
    expect(cellFor({ ...base, day: "2026-12-30", requests: rs }).status).toBe("EL");
    expect(cellFor({ ...base, day: "2026-12-30", holiday: "New Year's Eve", requests: rs }).status).toBe("HOLIDAY");
  });

  it("walks dates and finds the week's Monday", () => {
    expect(boardDays("2026-12-28", 5)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(mondayOf("2026-12-24")).toBe("2026-12-21");
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2026-12-28")).toBe("2026-12-28");
  });

  it("Saturday is WFH unless they tap in; approved leave beats a tap; a tap beats pending", () => {
    const sat = cellFor({ ...base, day: "2026-12-26" });
    expect(sat.status).toBe("WFH");
    expect(withTapsCell(sat, true)).toMatchObject({ status: "OFFICE", tapped: true });
    const el = cellFor({ ...base, day: "2026-12-23", requests: [{ type: "EL", status: "APPROVED", start: "2026-12-23", end: "2026-12-23" }] });
    expect(withTapsCell(el, true).status).toBe("EL");
    const pend = cellFor({ ...base, day: "2026-12-23", requests: [{ type: "SL", status: "PENDING", start: "2026-12-23", end: "2026-12-23" }] });
    expect(withTapsCell(pend, true)).toMatchObject({ status: "OFFICE", pending: false });
    expect(withTapsCell(pend, false)).toEqual(pend);
  });
});
