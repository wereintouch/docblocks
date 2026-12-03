// @vitest-environment node
// The data-row height presets: the unknown-value fallback, the line counts,
// and the track-height derivation over the font's line-box metric.
import { describe, expect, it } from "vitest";

import {
  DATABASE_ROW_HEIGHT_LINES,
  databaseRowTrackPx,
  resolveDatabaseRowHeight,
} from "../src/database/grid/row-height";

describe("the row-height preset's resolution", () => {
  it("an absent value stands the normal preset", () => {
    expect(resolveDatabaseRowHeight(undefined)).toBe("normal");
  });

  it("a known value stands as-is", () => {
    expect(resolveDatabaseRowHeight("normal")).toBe("normal");
    expect(resolveDatabaseRowHeight("medium")).toBe("medium");
    expect(resolveDatabaseRowHeight("large")).toBe("large");
  });

  it("an unknown value (a future writer's preset) falls back to normal", () => {
    expect(resolveDatabaseRowHeight("huge")).toBe("normal");
  });
});

describe("the row-height preset's line counts", () => {
  it("normal / medium / large stand one / two / four lines", () => {
    expect(DATABASE_ROW_HEIGHT_LINES).toEqual({ normal: 1, medium: 2, large: 4 });
  });
});

describe("the row-height track's derivation (the font's line-box metric)", () => {
  it("the normal preset keeps the fixed default track (the font metric stands unused)", () => {
    expect(databaseRowTrackPx("normal", 25.6)).toBe(32);
    expect(databaseRowTrackPx("normal", 0)).toBe(32);
  });

  it("the medium / large tracks derive from the line-box height plus the cell's vertical padding", () => {
    // 2 × 25.6 + 2 × 4 = 59.2 → 59.
    expect(databaseRowTrackPx("medium", 25.6)).toBe(59);
    // 4 × 25.6 + 2 × 4 = 110.4 → 110.
    expect(databaseRowTrackPx("large", 25.6)).toBe(110);
  });

  it("a zero line-box (no layout in the runtime) stands the padding-only track", () => {
    expect(databaseRowTrackPx("medium", 0)).toBe(8);
    expect(databaseRowTrackPx("large", 0)).toBe(8);
  });
});
