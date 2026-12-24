// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { selectSource, stageSource } from "../src/memory-bridge/imports/source";
import { ctx } from "./database-bridge-helpers";
import { workbookFile } from "./import-workbook";

describe("XLSX dates", () => {
  it("keeps a styled date in the first row when detecting headers", async () => {
    const source = await stageSource(
      workbookFile({
        formats: [14],
        sheets: { Dates: { cells: { A1: { value: 61, style: 0 }, A2: { value: 62, style: 0 } } } },
      })
    );
    const selected = selectSource(source, source.staged.defaults);
    expect(selected.records.map((record) => record.cells[0])).toEqual(["1900-03-01", "1900-03-02"]);
  });

  it("preserves styled dates alongside strictly parsed text in previews and published rows", async () => {
    const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true);
    const projection = await bridge.openProjection!({ revision: "DBX/1", scalarProfile: "exact-v1" });
    const imports = projection.extensions!.imports!;
    const source = await imports.stageImport(
      workbookFile({
        formats: [14],
        sheets: {
          Dates: {
            cells: {
              B1: "Date",
              C1: "Moment",
              D1: "Text",
              B2: { value: 61, style: 0 },
              C2: { value: 61, style: 0 },
              D2: { value: 61, style: 0 },
              B3: "31.12.2024",
              C3: "31.12.2024",
              D3: "31.12.2024",
              B4: "1900-03-01",
              C4: "1900-03-01",
              D4: "1900-03-01",
            },
          },
        },
      }),
      "upload"
    );
    const settings = {
      format: "xlsx" as const,
      sheet: "Dates",
      range: {
        header: { kind: "header" as const, firstRow: 1, lastRow: 1 },
        firstColumn: 2,
      },
      dateFormat: "DD.MM.YYYY",
      timezone: "UTC",
    };
    const inferred = await imports.previewImport(source.sourceId, {
      ...settings,
      range: { ...settings.range, lastDataRow: 3 },
    });
    expect(inferred.columns.map((column) => column.type)).toEqual(["date", "date", "date"]);
    expect(inferred.sample.map((row) => row.cells.B)).toEqual(["1900-03-01", "2024-12-31"]);
    const preview = await imports.previewImport(source.sourceId, {
      ...settings,
      overrides: [
        { sourceKey: "B", type: "date" },
        { sourceKey: "C", type: "timestamptz" },
        { sourceKey: "D", type: "text" },
      ],
    });
    expect(preview.sample.map((row) => [row.cells.B, row.cells.C, row.cells.D])).toEqual([
      ["1900-03-01", "1900-03-01T00:00:00Z", "1900-03-01"],
      ["2024-12-31", "2024-12-31T00:00:00Z", "31.12.2024"],
      [null, null, "1900-03-01"],
    ]);
    expect(preview.totals.skippedCells).toBe(2);
    await imports.startImport({ previewId: preview.previewId, jobId: "job", name: "Dates" }, ctx());
    await vi.waitFor(async () => expect((await imports.getImport("job")).state).toBe("succeeded"));
    const job = await imports.getImport("job");
    if (job.state !== "succeeded") throw new Error("Missing import");
    const snapshot = await projection.snapshotTable(job.tableRef.id, {});
    expect(snapshot.page.rows.map((row) => snapshot.columns.map((col) => row.cells[col.id]))).toEqual([
      ["1900-03-01", "1900-03-01T00:00:00Z", "1900-03-01"],
      ["2024-12-31", "2024-12-31T00:00:00Z", "31.12.2024"],
      [null, null, "1900-03-01"],
    ]);
  });
  it("decodes built-in date styles without changing fractional, fictitious or custom values", async () => {
    const source = await stageSource(
      workbookFile({
        formats: [0, 14, 15, 16, 17, 18, 164],
        sheets: {
          Dates: {
            cells: {
              A1: { value: 1, style: 1 },
              B1: { value: 59, style: 2 },
              C1: { value: 60, style: 3 },
              D1: { value: 61, style: 4 },
              E1: { value: 61.5, style: 1 },
              F1: { value: 61, style: 5 },
              G1: { value: 61, style: 6 },
              H1: { formula: "1+1", cachedValue: 2, style: 1 },
            },
          },
        },
      })
    );
    const selected = selectSource(source, {
      format: "xlsx",
      sheet: "Dates",
      range: { header: { kind: "noHeader", firstDataRow: 1 } },
    });
    expect(selected.records[0]?.cells).toEqual([
      "1900-01-01",
      "1900-02-28",
      "60",
      "1900-03-01",
      "61.5",
      "61",
      "61",
      "1900-01-02",
    ]);
  });

  it("preserves high precision fractional serials and converts only integral decimals", async () => {
    const source = await stageSource(
      workbookFile({
        formats: [14],
        sheets: {
          Dates: {
            cells: {
              A1: { value: "61.0000000000000000001", style: 0 },
              B1: { value: "60.9999999999999999999", style: 0 },
              C1: { value: "61.000", style: 0 },
              D1: { value: "2.9584650000000000001", style: 0 },
              E1: { value: "2958465.000", style: 0 },
              F1: { value: "2958466", style: 0 },
            },
          },
        },
      })
    );
    const selected = selectSource(source, {
      format: "xlsx",
      sheet: "Dates",
      range: { header: { kind: "noHeader", firstDataRow: 1 } },
    });
    expect(selected.records[0]?.cells).toEqual([
      "61.0000000000000000001",
      "60.9999999999999999999",
      "1900-03-01",
      "2.9584650000000000001",
      "9999-12-31",
      "2958466",
    ]);
  });

  it("uses the 1904 epoch and keeps out-of-range values intact", async () => {
    const source = await stageSource(
      workbookFile({
        date1904: true,
        formats: [14],
        sheets: {
          Data: {
            cells: {
              A1: { value: 0, style: 0 },
              B1: { value: 1, style: 0 },
              C1: { value: -1, style: 0 },
              D1: { value: 1e20, style: 0 },
            },
          },
        },
      })
    );
    const selected = selectSource(source, {
      format: "xlsx",
      sheet: "Data",
      range: { header: { kind: "noHeader", firstDataRow: 1 } },
    });
    expect(selected.records[0]?.cells).toEqual(["1904-01-01", "1904-01-02", "-1", "100000000000000000000"]);
  });
});
