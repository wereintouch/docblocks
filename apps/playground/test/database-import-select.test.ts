import { describe, expect, it } from "vitest";

import { readCsv, selectGrid, selectJson } from "../src/memory-bridge/imports/select";

const csv = { format: "csv", encoding: "utf-8", range: { header: { kind: "auto" } } } as const;
const bytes = (value: string) => new TextEncoder().encode(value);

describe("import selection", () => {
  it("keeps CSV physical record coordinates and quoted content", () => {
    const records = readCsv(bytes('Name,Note\r\nAlice,"one\ntwo"\r\nBob,end'), csv);
    expect(records).toEqual([
      { row: 1, cells: ["Name", "Note"] },
      { row: 2, cells: ["Alice", "one\ntwo"] },
      { row: 4, cells: ["Bob", "end"] },
    ]);
    expect(selectGrid(records, csv).records[1]!.location).toEqual({ kind: "grid", sheet: null, row: 4 });
  });

  it("decodes Windows-1251 and supports a manual delimiter", () => {
    const source = new Uint8Array([0xc8, 0xec, 0xff, 59, 0x41, 10, 0xc4, 0xe0, 59, 0x42]);
    const settings = { ...csv, encoding: "windows-1251" as const, delimiter: ";" };
    expect(readCsv(source, settings)).toEqual([
      { row: 1, cells: ["Имя", "A"] },
      { row: 2, cells: ["Да", "B"] },
    ]);
    expect(() => readCsv(bytes('"unfinished'), csv)).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("selects physical XLSX columns and preserves sheet identity", () => {
    const selected = selectGrid(
      [
        { row: 3, cells: [undefined, undefined, "Title", "Value"] },
        { row: 4, cells: [undefined, undefined, "x", 2] },
      ],
      {
        format: "xlsx",
        sheet: "Sheet",
        range: { header: { kind: "header", firstRow: 3, lastRow: 3 }, firstColumn: 3, lastColumn: 4 },
      }
    );
    expect(selected.fields).toEqual([
      { key: "C", label: "Title" },
      { key: "D", label: "Value" },
    ]);
    expect(selected.records[0]).toEqual({ location: { kind: "grid", sheet: "Sheet", row: 4 }, cells: ["x", 2] });
  });

  it("unions JSON keys without conflating absence and null", () => {
    const selected = selectJson(bytes('[{"__proto__":null,"n":9007199254740993},{"nested":{"a":1}}]'));
    expect(selected.fields.map((field) => field.key)).toEqual(["__proto__", "n", "nested"]);
    expect(selected.records[0]!.cells[0]).toBeNull();
    expect(selected.records[1]!.cells[0]).toBeUndefined();
    expect(selected.records[1]!.cells[2]).toEqual({ a: 1 });
  });

  it("retains top-level numeric lexemes and nested numbers", () => {
    const selected = selectJson(bytes('[{"n":9007199254740993,"nested":{"n":3}}]'));
    if (JSON.parse("1", (_key, value, context?: { source?: string }) => context?.source ?? value) === "1") {
      expect(selected.records[0]!.cells[0]).toBe("9007199254740993");
    }
    expect(selected.records[0]!.cells[1]).toEqual({ n: 3 });
  });

  it("accepts inclusive row and cell budgets and rejects excess", () => {
    const grid = Array.from({ length: 50000 }, (_, index) => ({ row: index + 1, cells: [] }));
    const settings = { ...csv, range: { header: { kind: "noHeader" as const, firstDataRow: 1 }, lastColumn: 20 } };
    expect(selectGrid(grid, settings).records).toHaveLength(50000);
    expect(() => selectGrid(grid, { ...settings, range: { ...settings.range, lastColumn: 21 } })).toThrow(
      expect.objectContaining({ code: "limit_exceeded", details: { reason: "max_cells" } })
    );
    expect(() => selectGrid([...grid, { row: 50001, cells: [] }], settings)).toThrow(
      expect.objectContaining({ code: "limit_exceeded", details: { reason: "max_rows" } })
    );
  });

  it("treats exact numeric strings as data when detecting headers", () => {
    const records = readCsv(bytes("9007199254740993,1e999\n2,3"), csv);
    expect(selectGrid(records, csv).range).toMatchObject({ header: { kind: "noHeader", firstDataRow: 1 } });
  });

  it("limits CSV records while honoring selected physical rows and columns", () => {
    const settings = {
      ...csv,
      range: { header: { kind: "noHeader" as const, firstDataRow: 2 }, lastDataRow: 2, firstColumn: 2, lastColumn: 2 },
    };
    const records = readCsv(bytes('ignored,header\n"unselected\nline",value\nend,ignored'), settings);
    expect(selectGrid(records, settings).records).toEqual([
      { location: { kind: "grid", sheet: null, row: 2 }, cells: ["value"] },
    ]);
    expect(() =>
      readCsv(bytes("x\n".repeat(50001)), { ...csv, range: { header: { kind: "noHeader", firstDataRow: 1 } } })
    ).toThrow(expect.objectContaining({ code: "limit_exceeded" }));
  });

  it("retains numeric lexemes for special and repeated keys", () => {
    const selected = selectJson(bytes('[{"__proto__":1e999,"n":3,"n":null}]'));
    expect(selected.records[0]!.cells).toEqual(["1e999", null]);
  });

  it("rejects oversized JSON structures and nonfinite nested values", () => {
    expect(() => selectJson(bytes(`[${'{"a":1},'.repeat(50001)}{}]`))).toThrow(
      expect.objectContaining({ code: "limit_exceeded" })
    );
    expect(() => selectJson(bytes('[{"a":{"n":1e999}}]'))).toThrow(expect.objectContaining({ code: "validation" }));
    expect(() => selectJson(bytes(`[{"a":[${"0,".repeat(4000001)}0]}]`))).toThrow(
      expect.objectContaining({ code: "limit_exceeded" })
    );
  });

  it("preserves escaped quotes and applies inclusive auto-header row limits", () => {
    expect(readCsv(bytes('"a""b",x'), csv)[0]!.cells).toEqual(['a"b', "x"]);
    expect(readCsv(bytes(`name\n${"1\n".repeat(50000)}`), csv)).toHaveLength(50001);
    expect(() => readCsv(bytes(`name\n${"1\n".repeat(50001)}`), csv)).toThrow(
      expect.objectContaining({ code: "limit_exceeded" })
    );
  });

  it("validates malformed selection settings", () => {
    expect(() => readCsv(bytes("a"), { ...csv, range: { header: { kind: "noHeader", firstDataRow: 0 } } })).toThrow(
      expect.objectContaining({ code: "validation" })
    );
    expect(() =>
      selectGrid([], { ...csv, range: { header: { kind: "noHeader", firstDataRow: 1 }, lastDataRow: 0 } })
    ).toThrow(expect.objectContaining({ code: "validation" }));
  });

  it("reports selected column limits", () => {
    expect(() =>
      selectGrid([{ row: 1, cells: [] }], {
        ...csv,
        range: { header: { kind: "noHeader", firstDataRow: 1 }, firstColumn: 1, lastColumn: 201 },
      })
    ).toThrow(expect.objectContaining({ code: "limit_exceeded", details: { reason: "max_columns" } }));
  });
});
