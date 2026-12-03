import { describe, expect, it } from "vitest";

import { conditionMatches, parseCellValue } from "../src/database/bridge/filter";
import { formatCellDateTime, parseCellDateTime } from "../src/database/grid/cell-datetime";
import { wireInstant } from "./instant-label";

// @vitest-environment node
// The datetime wire contract: the commit stands the UTC's instant over the
// entered local calendar (the browser's tz is the only context the wire
// carries — the backend's tz-less read of a wall-clock stands the shifted
// instant), the cell's parse reads the wire instants as the instant (the
// local-calendar display), and the legacy's offsetless stand keeps the
// local calendar's parse.
process.env.TZ = "UTC+03:00";

const local = (year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0) =>
  new Date(year, month - 1, day, hours, minutes, seconds);

describe("formatCellDateTime — the commit's wire instant", () => {
  it("stands the entered local calendar's instant (the w.r.t.'s stand)", () => {
    // The entered 18:30 local (the UTC+03:00 stand) stands the 15:30's
    // instant — the display re-reads it as 18:30 local (the w.r.t.).
    expect(formatCellDateTime(local(2026, 3, 15, 18, 30))).toBe(wireInstant(2026, 3, 15, 18, 30));
    expect(formatCellDateTime(local(2026, 3, 15, 18, 30, 45))).toBe(wireInstant(2026, 3, 15, 18, 30, 45));
    // The midnight zero's stand stands the date only (the no-time's
    // unambiguity's stand).
    expect(formatCellDateTime(local(2026, 3, 15))).toBe("2026-03-15");
  });

  it("the round-trip: the committed instant re-reads as the entered local calendar (the w.r.t.)", () => {
    const entered = local(2026, 3, 15, 18, 30);
    expect(parseCellDateTime(formatCellDateTime(entered)!)).toEqual(entered);
  });
});

describe("parseCellDateTime — the wire-format tolerance", () => {
  it("parses the canonical commit forms", () => {
    expect(parseCellDateTime("2026-12-03")).not.toBeNull();
    expect(parseCellDateTime("2026-12-03T14:30")).not.toBeNull();
    expect(parseCellDateTime("2026-12-03T14:30:00")).not.toBeNull();
  });

  it("parses the backend's wire instants (the ISO suffix / the fractional seconds)", () => {
    expect(parseCellDateTime("2026-12-03T14:30:00Z")).not.toBeNull();
    expect(parseCellDateTime("2026-12-03T14:30:00+00:00")).not.toBeNull();
    expect(parseCellDateTime("2026-12-03T14:30:00.123456Z")).not.toBeNull();
  });

  it("applies the wire's offset to the instant (not guessed locally)", () => {
    // The wire's instant stands the same absolute instant over the
    // different forms (the offset's apply, not the local calendar's guess);
    // the local display follows the process's zone.
    const parsed = parseCellDateTime("2026-12-03T14:30:00Z");
    expect(parsed?.getTime()).toBe(Date.parse("2026-12-03T14:30:00Z"));
    // The offset's non-zero stand: the 17:30's +03:00 instant = the 14:30's
    // UTC instant (the same instant over the different forms).
    const offsetParsed = parseCellDateTime("2026-12-03T17:30:00+03:00");
    expect(offsetParsed?.getTime()).toBe(Date.parse("2026-12-03T17:30:00+03:00"));
    // The fractional seconds' instant stands its own instant (the ms's
    // stand over the read).
    expect(parseCellDateTime("2026-12-03T14:30:00.123456Z")?.getTime()).toBe(Date.parse("2026-12-03T14:30:00.123456Z"));
  });

  it("the offsetless stand keeps the local calendar (the legacy's commit's form)", () => {
    expect(parseCellDateTime("2026-12-03T14:30")?.getTime()).toBe(local(2026, 12, 3, 14, 30).getTime());
    expect(parseCellDateTime("2026-12-03")?.getTime()).toBe(local(2026, 12, 3).getTime());
  });

  it("stands null over an absent / invalid value", () => {
    expect(parseCellDateTime(null)).toBeNull();
    expect(parseCellDateTime(undefined)).toBeNull();
    expect(parseCellDateTime("")).toBeNull();
    expect(parseCellDateTime("garbage")).toBeNull();
  });
});

describe("parseCellValue — the datetime's ISO validation", () => {
  it("passes the date-only stand through as-is", () => {
    expect(parseCellValue("datetime", "2024-05-17")).toEqual({ ok: true, value: "2024-05-17" });
  });

  it("normalizes the offsetless's wall-clock to the instant form (the local calendar's instant)", () => {
    // The 10:30's local (the UTC+03:00's stand) stands the 07:30's instant.
    expect(parseCellValue("datetime", "2024-05-17T10:30")).toEqual({
      ok: true,
      value: wireInstant(2024, 5, 17, 10, 30),
    });
    expect(parseCellValue("datetime", "2024-05-17T10:30:15")).toEqual({
      ok: true,
      value: wireInstant(2024, 5, 17, 10, 30, 15),
    });
  });

  it("normalizes a wire instant to the canonical instant form (the instant's own stand)", () => {
    expect(parseCellValue("datetime", "2024-05-17T10:30:00Z")).toEqual({ ok: true, value: "2024-05-17T10:30:00Z" });
    expect(parseCellValue("datetime", "2024-05-17T10:30:00+00:00")).toEqual({
      ok: true,
      value: "2024-05-17T10:30:00Z",
    });
    // The fractional seconds' stand stands the seconds' truncation (the
    // input's precision's stand).
    expect(parseCellValue("datetime", "2024-05-17T10:30:00.123456Z")).toEqual({
      ok: true,
      value: "2024-05-17T10:30:00Z",
    });
  });

  it("rejects the locale / the time-only shapes (the backend's 422 stand)", () => {
    expect(parseCellValue("datetime", "12/09/2026 11:11").ok).toBe(false);
    expect(parseCellValue("datetime", "11:11").ok).toBe(false);
    expect(parseCellValue("datetime", "garbage").ok).toBe(false);
  });
});

describe("conditionMatches — the datetime's 'is' stand over the instants", () => {
  it("the same instant over the different forms stands the match", () => {
    // The legacy's offsetless stand and the wire's instant (the same
    // instant).
    expect(conditionMatches("is", "2026-10-05T14:30", wireInstant(2026, 10, 5, 14, 30))).toBe(true);
    expect(conditionMatches("is", "2026-10-05T14:30:00+03:00", "2026-10-05T11:30:00Z")).toBe(true);
    expect(conditionMatches("is not", "2026-10-05T14:30", wireInstant(2026, 10, 5, 14, 30))).toBe(false);
  });

  it("the different instants stand no match", () => {
    expect(conditionMatches("is", "2026-10-05T14:30", wireInstant(2026, 10, 5, 14, 31))).toBe(false);
  });

  it("the non-date's stand keeps the string's compare", () => {
    expect(conditionMatches("is", "plain", "plain")).toBe(true);
    expect(conditionMatches("is", "plain", "other")).toBe(false);
  });
});
