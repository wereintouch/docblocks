import { describe, expect, it } from "vitest";

import { UNCACHED } from "../src/memory-bridge/imports/constants";
import type { ImportSelection } from "../src/memory-bridge/imports/models";
import { buildImportPlan } from "../src/memory-bridge/imports/preview";

const selection: ImportSelection = {
  sheet: { id: "s", name: "Sheet" },
  range: {
    kind: "grid",
    header: { kind: "header", firstRow: 3, lastRow: 3 },
    firstColumn: 3,
    lastColumn: 5,
    lastDataRow: 6,
  },
  fields: [
    { key: "C", label: "Code" },
    { key: "D", label: "Flag" },
    { key: "E", label: "Count" },
  ],
  records: [
    { location: { kind: "grid", sheet: "s", row: 4 }, cells: ["00123", "bad", "oops"] },
    { location: { kind: "grid", sheet: "s", row: 5 }, cells: ["00234", null, "1"] },
    { location: { kind: "grid", sheet: "s", row: 6 }, cells: ["00345", "true", UNCACHED] },
  ],
};

function singleColumn(values: string[]): ImportSelection {
  return {
    sheet: null,
    range: { kind: "json", firstIndex: 0, lastIndex: values.length - 1 },
    fields: [{ key: "v", label: "Value" }],
    records: values.map((value, index) => ({ location: { kind: "json", index }, cells: [value] })),
  };
}

describe("import preview", () => {
  it("infers ISO and explicitly formatted dates without treating ambiguous dates or codes as dates", () => {
    const plan = (values: string[], dateFormat?: string) =>
      buildImportPlan(singleColumn(values), { format: "json", dateFormat }, "p", 10);
    expect(plan(["2024-02-29", ""]).preview.columns[0]?.type).toBe("date");
    expect(plan(["2024-02-29", ""]).rows[1]?.cells.v).toBeNull();
    expect(plan(["2024-02-29T12:30:00Z"]).preview.columns[0]?.type).toBe("timestamptz");
    expect(plan(["31.12.2024"], "DD.MM.YYYY").rows[0]?.cells.v).toBe("2024-12-31");
    expect(plan(["01/02/2024"]).preview.columns[0]?.type).toBe("text");
    expect(plan(["00123"]).preview.columns[0]?.type).toBe("text");
  });

  it("converts explicit dates and local instants, rejecting gaps, folds and invalid dates", () => {
    for (const [format, input] of [
      ["YYYY-MM-DD", "2024-12-31"],
      ["DD.MM.YYYY", "31.12.2024"],
      ["DD/MM/YYYY", "31/12/2024"],
      ["MM/DD/YYYY", "12/31/2024"],
    ] as const) {
      const plan = buildImportPlan(
        singleColumn([input, ""]),
        { format: "json", dateFormat: format, overrides: [{ sourceKey: "v", type: "date" }] },
        "p",
        10
      );
      expect(plan.rows.map((row) => row.cells.v)).toEqual(["2024-12-31", null]);
      expect(plan.issues).toHaveLength(0);
    }
    const plan = buildImportPlan(
      singleColumn([
        "10/03/2024 02:30",
        "03/11/2024 01:30",
        "15/01/2024 12:30",
        "2024-01-15T12:30:00Z",
        "31/02/2024 12:30",
      ]),
      {
        format: "json",
        dateFormat: "DD/MM/YYYY",
        timezone: "America/New_York",
        overrides: [{ sourceKey: "v", type: "timestamptz" }],
      },
      "p",
      10
    );
    expect(plan.rows.map((row) => row.cells.v)).toEqual([
      null,
      null,
      "2024-01-15T17:30:00Z",
      "2024-01-15T12:30:00Z",
      null,
    ]);
    expect(plan.issues).toHaveLength(3);
  });

  it("rejects invalid date settings before reading rows", () => {
    expect(() => buildImportPlan(singleColumn([]), { format: "json", dateFormat: "invalid" }, "p", 1)).toThrow();
    expect(() => buildImportPlan(singleColumn([]), { format: "json", timezone: "Invalid/Zone" }, "p", 1)).toThrow();
  });
  it("rejects invalid nonnullable rows and counts only retained row cell errors", () => {
    const result = buildImportPlan(
      selection,
      {
        format: "xlsx",
        sheet: "s",
        range: { header: { kind: "auto" } },
        overrides: [
          { sourceKey: "D", type: "boolean" },
          { sourceKey: "E", type: "integer" },
        ],
      },
      "preview",
      10
    );
    expect(result.preview.columns.map((column) => column.type)).toEqual(["text", "boolean", "integer"]);
    expect(result.preview.totals).toEqual({ dataRows: 3, createdRows: 1, skippedRows: 2, skippedCells: 1 });
    expect(result.issues.map((issue) => [issue.location, issue.disposition])).toEqual([
      [{ kind: "grid", sheet: "s", row: 4, field: "D" }, "skipRow"],
      [{ kind: "grid", sheet: "s", row: 5, field: "D" }, "skipRow"],
      [{ kind: "grid", sheet: "s", row: 6, field: "E" }, "skipCell"],
    ]);
    expect(result.rows[0]?.cells).toEqual({ C: "00345", D: true, E: null });
  });

  it("validates overrides and bounds preview issues without losing full results", () => {
    const source: ImportSelection = {
      sheet: null,
      range: { kind: "json", firstIndex: 0, lastIndex: 101 },
      fields: [{ key: "n", label: "Number" }],
      records: Array.from({ length: 102 }, (_, index) => ({
        location: { kind: "json" as const, index },
        cells: ["bad"],
      })),
    };
    const settings = { format: "json" as const, overrides: [{ sourceKey: "n", type: "integer" as const }] };
    const plan = buildImportPlan(source, settings, "p", 2);
    expect(plan.issues).toHaveLength(102);
    expect(plan.preview.issues).toHaveLength(100);
    expect(plan.preview.sample).toHaveLength(2);
    expect(plan.preview.totals.skippedCells).toBe(102);
    expect(() => buildImportPlan(source, { format: "json", overrides: [{ sourceKey: "missing" }] }, "p", 1)).toThrow();
    expect(() =>
      buildImportPlan(source, { format: "json", overrides: [{ sourceKey: "n" }, { sourceKey: "n" }] }, "p", 1)
    ).toThrow();
  });

  it("keeps exact decimal strings and derives explicitly selected enum labels", () => {
    const source: ImportSelection = {
      sheet: null,
      range: { kind: "json", firstIndex: 0, lastIndex: 1 },
      fields: [
        { key: "amount", label: "Amount" },
        { key: "tag", label: "Tag" },
      ],
      records: [
        { location: { kind: "json", index: 0 }, cells: ["9223372036854775807", "One"] },
        { location: { kind: "json", index: 1 }, cells: ["42", "Two"] },
      ],
    };
    const plan = buildImportPlan(source, { format: "json", overrides: [{ sourceKey: "tag", type: "enum" }] }, "p", 2);
    expect(plan.rows[0]?.cells.amount).toBe("9223372036854775807");
    expect(plan.preview.columns[1]?.enumOptions).toEqual([{ name: "One" }, { name: "Two" }]);
    expect(plan.rows[0]?.cells.tag).toBe("One");
  });

  it("preserves missing and null JSON keys, nested values, and all retained rows", () => {
    const source: ImportSelection = {
      sheet: null,
      range: { kind: "json", firstIndex: 0, lastIndex: 1 },
      fields: [
        { key: "__proto__", label: "" },
        { key: "payload", label: "" },
      ],
      records: [
        { location: { kind: "json", index: 0 }, cells: [undefined, { nested: [1, null] }] },
        { location: { kind: "json", index: 1 }, cells: [null, { nested: [2] }] },
      ],
    };
    const result = buildImportPlan(source, { format: "json" }, "p", 1);
    expect(result.rows).toHaveLength(2);
    expect(result.preview.sample).toHaveLength(1);
    expect(Object.hasOwn(result.rows[0]!.cells, "__proto__")).toBe(false);
    expect(Object.hasOwn(result.rows[1]!.cells, "__proto__")).toBe(true);
    expect(result.rows[1]!.cells["__proto__"]).toBeNull();
    expect(result.rows[0]!.cells.payload).toEqual({ nested: [1, null] });
    expect(new Set(result.preview.columns.map((column) => column.name)).size).toBe(2);
  });
});
