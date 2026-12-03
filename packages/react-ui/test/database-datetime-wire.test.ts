import { describe, expect, it } from "vitest";

import { parseCellValue } from "../src/database/bridge/filter";
import { parseCellDateTime } from "../src/database/grid/cell-datetime";

// @vitest-environment node
// The datetime wire-format tolerance: the cell's parse reads the backend's
// instants (the ISO suffix / the fractional seconds) and the paste's
// validation admits only the ISO shapes (the locale forms stand rejected,
// so the backend's strict fromisoformat never 422s the whole batch).
process.env.TZ = "UTC";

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
    const parsed = parseCellDateTime("2026-12-03T14:30:00+00:00");
    expect(parsed?.toISOString().startsWith("2026-12-03T14:30:00")).toBe(true);
  });

  it("stands null over an absent / invalid value", () => {
    expect(parseCellDateTime(null)).toBeNull();
    expect(parseCellDateTime(undefined)).toBeNull();
    expect(parseCellDateTime("")).toBeNull();
    expect(parseCellDateTime("garbage")).toBeNull();
  });
});

describe("parseCellValue — the datetime's ISO validation", () => {
  it("passes the canonical commit form through as-is", () => {
    expect(parseCellValue("datetime", "2024-05-17")).toEqual({ ok: true, value: "2024-05-17" });
    expect(parseCellValue("datetime", "2024-05-17T10:30")).toEqual({ ok: true, value: "2024-05-17T10:30" });
  });

  it("normalizes a wire instant to the canonical form before the write", () => {
    expect(parseCellValue("datetime", "2024-05-17T10:30:00Z")).toEqual({ ok: true, value: "2024-05-17T10:30" });
    expect(parseCellValue("datetime", "2024-05-17T10:30:00+00:00")).toEqual({ ok: true, value: "2024-05-17T10:30" });
  });

  it("rejects the locale / the time-only shapes (the backend's 422 stand)", () => {
    expect(parseCellValue("datetime", "12/09/2026 11:11").ok).toBe(false);
    expect(parseCellValue("datetime", "11:11").ok).toBe(false);
    expect(parseCellValue("datetime", "garbage").ok).toBe(false);
  });

  it("admits the fractional seconds as a wire instant", () => {
    expect(parseCellValue("datetime", "2024-05-17T10:30:00.123456Z").ok).toBe(true);
  });
});
