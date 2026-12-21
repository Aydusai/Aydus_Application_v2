import { describe, expect, it } from "vitest";
import { formatTime, joinTime, parseTime, splitTime, timeInRange } from "@/app/(portal)/ui/time";

describe("parseTime", () => {
  it.each([
    ["9", "09:00"], ["9:30", "09:30"], ["930", "09:30"], ["930pm", "21:30"], ["9:30 PM", "21:30"],
    ["21:15", "21:15"], ["12a", "00:00"], ["12pm", "12:00"], ["12", "12:00"], ["0", "00:00"],
    ["1230", "12:30"], ["9.30 a.m.", "09:30"], ["  7 pm ", "19:00"], ["2359", "23:59"],
  ])("%s -> %s", (raw, want) => expect(parseTime(raw)).toBe(want));
  it.each(["", "abc", "25", "13pm", "0am", "9:60", "12345", "9:3"])("rejects %s", (raw) => expect(parseTime(raw)).toBeNull());
});

describe("formatTime / splitTime / joinTime", () => {
  it("formats 12-hour without seconds", () => {
    expect(formatTime("09:00")).toBe("9:00 AM");
    expect(formatTime("00:05")).toBe("12:05 AM");
    expect(formatTime("12:00")).toBe("12:00 PM");
    expect(formatTime("21:15")).toBe("9:15 PM");
    expect(formatTime("")).toBe("");
  });
  it("round-trips through 12-hour parts", () => {
    for (const v of ["00:00", "06:45", "12:00", "12:30", "18:05", "23:59"]) {
      const p = splitTime(v)!;
      expect(joinTime(p.h12, p.m, p.pm)).toBe(v);
    }
  });
  it("checks ranges", () => {
    expect(timeInRange("08:30", "08:25")).toBe(true);
    expect(timeInRange("08:20", "08:25")).toBe(false);
    expect(timeInRange("20:01", undefined, "20:00")).toBe(false);
  });
});
