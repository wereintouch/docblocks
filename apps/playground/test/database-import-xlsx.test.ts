// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { LIMITS, UNCACHED } from "../src/memory-bridge/imports/constants";
import { selectSource, stageSource } from "../src/memory-bridge/imports/source";
import { readWorkbook } from "../src/memory-bridge/imports/xlsx";
import { workbookFile } from "./import-workbook";

async function bytes(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

describe("XLSX workbook import", () => {
  it("reads multiple sheets, cached values, sparse positions and merged cells", async () => {
    const file = workbookFile({
      sheets: {
        First: {
          cells: {
            C3: "00123",
            D3: true,
            E3: 42,
            F3: { formula: "1+1", value: 2 },
            G3: { formula: "1+1" },
            H3: "top",
            I3: "ignored",
          },
          mergedRanges: ["H3:I3"],
        },
        Second: { cells: { A1: "other" } },
      },
    });
    const result = await readWorkbook(await bytes(file));
    expect(result.get("First")).toEqual([
      { row: 3, cells: [undefined, undefined, "00123", true, "42", "2", UNCACHED, "top"] },
    ]);
    expect(result.get("Second")).toEqual([{ row: 1, cells: ["other"] }]);
  });

  it("reads cached formulas and cells at physical worksheet boundaries", async () => {
    const file = workbookFile({
      sheets: { Data: { cells: { A1: { formula: "=1+1", cachedValue: 2 }, XFD1048576: "last" } } },
    });
    const rows = (await readWorkbook(await bytes(file))).get("Data")!;
    expect(rows[0]?.cells[0]).toBe("2");
    expect(rows[1]?.row).toBe(1048576);
    expect(rows[1]?.cells[16383]).toBe("last");
    expect(Object.keys(rows[1]!.cells)).toEqual(["16383"]);
  });

  it("treats an empty numeric formula cache as uncached", async () => {
    const file = workbookFile({ sheets: { Data: { cells: { A1: { formula: "=1+1", cachedValue: null } } } } });
    expect((await readWorkbook(await bytes(file))).get("Data")?.[0]?.cells[0]).toBe(UNCACHED);
  });

  it.each(["XFE1", "A1048577"])("rejects the out-of-bounds address %s", async (ref) => {
    const file = workbookFile({ sheets: { Data: { cells: { [ref]: "bad" } } } });
    await expect(readWorkbook(await bytes(file))).rejects.toMatchObject({ code: "validation" });
  });

  it("validates every sheet during staging and selects sheets repeatedly", async () => {
    await expect(
      stageSource(workbookFile({ sheets: { Good: { cells: { A1: "ok" } }, Bad: { cells: { XFE1: "bad" } } } }))
    ).rejects.toMatchObject({ code: "validation" });
    const source = await stageSource(
      workbookFile({ sheets: { First: { cells: { A1: "one" } }, Second: { cells: { A1: "two" } } } })
    );
    expect(source.staged.sheets.map((sheet) => sheet.name)).toEqual(["First", "Second"]);
    expect(source.workbook!.get("First")).not.toBe(source.workbook!.get("First"));
    for (const [sheet, value] of [
      ["Second", "two"],
      ["First", "one"],
      ["Second", "two"],
    ]) {
      const selection = selectSource(source, {
        format: "xlsx",
        sheet: sheet!,
        range: { header: { kind: "noHeader", firstDataRow: 1 } },
      });
      expect(selection.records[0]?.cells).toEqual([value]);
    }
  });

  it("counts unused entries toward the expanded archive budget", async () => {
    const file = workbookFile({ sheets: { Data: { cells: { A1: "ok" } } } }, LIMITS.maxExpandedBytes + 1);
    await expect(stageSource(file)).rejects.toMatchObject({
      code: "payload_too_large",
      details: { reason: "max_expanded_bytes" },
    });
  });

  it("rejects malformed archives", async () => {
    await expect(readWorkbook(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});
