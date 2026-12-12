import { describe, expect, it } from "vitest";

import type { BridgeColumn } from "../src/database/bridge";
import {
  buildDatabaseGridClipboard,
  parseDatabaseGridPayload,
  resolveStructuredGridCell,
  resolveTextGridCell,
} from "../src/database/grid/grid-cell-clipboard";

const INTEGER: BridgeColumn = { id: "integer", name: "Integer", type: "bigint", exactNumber: "integer" };
const NUMERIC: BridgeColumn = { id: "numeric", name: "Numeric", type: "numeric", exactNumber: "numeric", decimals: 2 };
const MAX_INTEGER = "9223372036854775807";
const MIN_INTEGER = "-9223372036854775808";
const MAX_SCALE = `0.${"1".repeat(128)}`;
const MAX_DIGITS = "9".repeat(1000);

function resolveBoth(column: BridgeColumn, raw: string) {
  return [resolveTextGridCell(column, raw), resolveStructuredGridCell(column, raw)];
}

describe("copying and pasting projected number cells", () => {
  it("round-trips raw strings in TSV and the same-table payload even with display formatting", () => {
    const amount = "9007199254740993.123456789";
    const columns = [INTEGER, { ...NUMERIC, thousands: true, prefix: "USD" }];
    const clipboard = buildDatabaseGridClipboard({
      tableId: "table",
      rows: [{ rowId: "row", cells: { integer: MAX_INTEGER, numeric: amount } }],
      columns,
      selectionFrame: { anchorR: 0, anchorC: 0, cursorR: 0, cursorC: 1 },
      refTableData: {},
      locale: "en",
    });
    expect(clipboard?.text).toBe(`${MAX_INTEGER}\t${amount}`);
    const cells = parseDatabaseGridPayload(clipboard?.payload ?? "", "table");
    expect(cells).toEqual([[MAX_INTEGER, amount]]);
    for (const [index, column] of columns.entries()) {
      const value = index === 0 ? MAX_INTEGER : amount;
      expect(resolveTextGridCell(column, clipboard?.text.split("\t")[index] ?? "")).toEqual({ ok: true, value });
      expect(resolveStructuredGridCell(column, cells?.[0]?.[index])).toEqual({ ok: true, value });
    }
  });

  it.each([MAX_INTEGER, MIN_INTEGER, "0"])("keeps the canonical INT64 string %s", (value) => {
    expect(resolveBoth(INTEGER, value)).toEqual([
      { ok: true, value },
      { ok: true, value },
    ]);
  });

  it.each([MAX_SCALE, MAX_DIGITS])("preserves the full decimal domain without a display precision cap", (value) => {
    expect(resolveBoth(NUMERIC, value)).toEqual([
      { ok: true, value },
      { ok: true, value },
    ]);
  });

  it.each(["9223372036854775808", "-9223372036854775809", "2.5", "01", "-0"])(
    "rejects a noncanonical or overflowing INT64 string: %s",
    (raw) => {
      expect(resolveBoth(INTEGER, raw).map(({ ok }) => ok)).toEqual([false, false]);
    }
  );

  it.each(["1.20", "+1", "1e2", "1 ", " ", "1\n", "-0", `0.${"1".repeat(129)}`, `${MAX_DIGITS}1`])(
    "rejects a noncanonical or overflowing decimal string: %s",
    (raw) => {
      expect(resolveBoth(NUMERIC, raw).map(({ ok }) => ok)).toEqual([false, false]);
    }
  );

  it("rejects structured JSON numbers and negatives in unsigned columns", () => {
    expect(resolveStructuredGridCell(INTEGER, 19).ok).toBe(false);
    expect(resolveStructuredGridCell(NUMERIC, 1.5).ok).toBe(false);
    expect(resolveBoth({ ...NUMERIC, allowNegative: false }, "-1.5").map(({ ok }) => ok)).toEqual([false, false]);
  });

  it("clears only an empty TSV field or structured null", () => {
    expect(resolveTextGridCell(NUMERIC, "")).toEqual({ ok: true, value: null });
    expect(resolveStructuredGridCell(NUMERIC, null)).toEqual({ ok: true, value: null });
    expect(resolveStructuredGridCell(NUMERIC, "").ok).toBe(false);
  });

  it("retains the classic number contract when the exact marker is absent", () => {
    const classic = { id: INTEGER.id, name: INTEGER.name, type: INTEGER.type };
    expect(resolveTextGridCell(classic, "1e2")).toEqual({ ok: true, value: 100 });
    expect(resolveStructuredGridCell(classic, 100)).toEqual({ ok: true, value: 100 });
    expect(resolveStructuredGridCell(classic, "100").ok).toBe(false);
  });
});
