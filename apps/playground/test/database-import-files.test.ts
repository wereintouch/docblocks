// @vitest-environment jsdom
import type { ImportIssue, ImportSettings } from "docblocks-react-ui";
import { File } from "node:buffer";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx } from "./database-bridge-helpers";
import { workbookFile } from "./import-workbook";

interface FileCase {
  name: string;
  given: {
    workbook?: Parameters<typeof workbookFile>[0];
    csv?: string;
    json?: unknown[];
    sampleRowLimit?: number;
  };
  when: { steps: Array<{ settings?: ImportSettings; input?: { jobId: string; name: string } }> };
  then: {
    preview: {
      sourceKeysInOrder?: string[];
      sourceKeys?: string[];
      inferredTypes: Record<string, string>;
      nullableBySourceKey: Record<string, boolean>;
      sampleRowCount?: number;
      sampleRowsBySourceKey?: Record<string, unknown>[];
      totals: { dataRows: number; createdRows: number; skippedRows: number; skippedCells: number };
      headerLabels?: { C: string; remaining: { count: number; unique: boolean; nonEmpty: boolean; editable: boolean } };
    };
    job?: { jobId: string; state: string; processed: number; total: number; totals: Record<string, number> };
    issuesByCoordinate: Record<string, ImportIssue>;
    importedRowsBySourceKey: Record<string, unknown>[];
    computedColumnIds?: string[];
    importUndoEntries?: number;
  };
}

const FIXTURE = JSON.parse(readFileSync("../../packages/react-ui/conformance/dbx-v1/X02.json", "utf8")) as {
  cases: FileCase[];
};
const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;

function fileFor(test: FileCase): globalThis.File {
  if (test.given.workbook) return workbookFile(test.given.workbook);
  const content = test.given.csv ?? JSON.stringify(test.given.json);
  const name = test.given.csv === undefined ? "fixture.json" : "fixture.csv";
  return new File([content], name) as globalThis.File;
}

describe("file import conformance", () => {
  FIXTURE.cases.slice(0, 4).forEach((test, index) =>
    it(test.name, async () => {
      const options = { importSampleLimit: test.given.sampleRowLimit ?? 1 };
      const memory = index === 0 ? createMemoryDatabaseBridge(options) : createMemoryDatabaseBridge();
      const bridge = await withFormulaProjection(memory, true).openProjection!(OFFER);
      const imports = bridge.extensions!.imports!;
      expect(imports).toBeDefined();
      const source = await imports.stageImport(fileFor(test), `request-${index}`);
      const initial = await imports.previewImport(source.sourceId, source.defaults);
      const settings = test.when.steps.find((step) => step.settings)?.settings;
      if (!settings) throw new Error("Missing selected preview settings");
      const preview = await imports.previewImport(source.sourceId, settings);
      const expected = test.then.preview;
      const keys = expected.sourceKeysInOrder ?? expected.sourceKeys;
      expect(preview.columns.map((column) => column.sourceKey)).toEqual(keys);
      for (const [key, type] of Object.entries(expected.inferredTypes)) {
        expect(preview.columns.find((column) => column.sourceKey === key)?.type).toBe(type);
      }
      for (const [key, nullable] of Object.entries(expected.nullableBySourceKey)) {
        expect(preview.columns.find((column) => column.sourceKey === key)?.nullable).toBe(nullable);
      }
      expect(preview.totals).toEqual(expected.totals);
      if (expected.sampleRowCount !== undefined) expect(preview.sample).toHaveLength(expected.sampleRowCount);
      if (expected.sampleRowsBySourceKey) {
        expect(preview.sample.map((row) => row.cells)).toEqual(expected.sampleRowsBySourceKey);
        expect(Object.hasOwn(preview.sample[0]!.cells, "note")).toBe(false);
        expect(Object.hasOwn(preview.sample[1]!.cells, "note")).toBe(true);
      }
      if (index === 1) {
        expect(initial.columns.map((column) => column.sourceKey)).toEqual(
          preview.columns.map((column) => column.sourceKey)
        );
        expect(initial.sample[0]?.cells.code).toEqual(preview.sample[0]?.cells.code);
        expect(initial.sample[0]?.cells.label).toEqual(preview.sample[0]?.cells.label);
      }
      if (expected.headerLabels) {
        expect(preview.columns[0]!.name).toBe(expected.headerLabels.C);
        const labels = preview.columns.slice(1).map((column) => column.name);
        expect(labels).toHaveLength(expected.headerLabels.remaining.count);
        expect(new Set(labels).size).toBe(labels.length);
        expect(labels.every((label) => label.length > 0)).toBe(true);
        const renamed = await imports.previewImport(source.sourceId, {
          ...settings,
          overrides: [...(settings.overrides ?? []), { sourceKey: preview.columns[2]!.sourceKey, name: "Renamed" }],
        });
        expect(renamed.columns[2]!.name).toBe("Renamed");
      }
      const jobId = test.then.job?.jobId ?? `job-${index}`;
      const mutation = ctx();
      await imports.startImport({ jobId, previewId: preview.previewId, name: "Imported items" }, mutation);
      await vi.waitFor(async () => {
        const job = await imports.getImport(jobId);
        expect(["succeeded", "failed", "cancelled"]).toContain(job.state);
      });
      const job = await imports.getImport(jobId);
      expect(job.state).toBe("succeeded");
      if (job.state !== "succeeded") throw new Error("Import did not succeed");
      if (test.then.job) expect(job).toMatchObject(test.then.job);
      expect(job.total).toBe(expected.totals.dataRows);
      expect(job.processed).toBe(expected.totals.dataRows);
      expect(job.totals).toEqual({
        createdRows: expected.totals.createdRows,
        skippedRows: expected.totals.skippedRows,
        skippedCells: expected.totals.skippedCells,
      });
      const issues = await imports.readImportIssues(jobId);
      expect(issues.nextCursor).toBeNull();
      expect(issues.items).toEqual(expect.arrayContaining(Object.values(test.then.issuesByCoordinate)));
      expect(issues.items).toHaveLength(Object.keys(test.then.issuesByCoordinate).length);
      const snapshot = await bridge.snapshotTable(job.tableRef.id, {});
      const columns = snapshot.columns.filter((column) => !column.system).sort((a, b) => a.position - b.position);
      expect(columns).toHaveLength(preview.columns.filter((column) => !column.skip).length);
      expect(snapshot.page.nextCursor).toBeNull();
      expect(
        snapshot.page.rows.map((row) =>
          Object.fromEntries(
            columns.map((column, i) => [
              preview.columns.filter((item) => !item.skip)[i]!.sourceKey,
              row.cells[column.id] ?? null,
            ])
          )
        )
      ).toEqual(test.then.importedRowsBySourceKey);
      expect(memory.getRowCount(job.tableRef.id)).toBe(expected.totals.createdRows);
      const restored = createMemoryDatabaseBridge({ snapshot: memory.captureSnapshot() });
      const reader = await withFormulaProjection(restored, true).openProjection!(OFFER);
      expect((await reader.snapshotTable(job.tableRef.id, {})).page.rows).toEqual(snapshot.page.rows);
      expect(await reader.extensions!.imports!.listImports()).toEqual([]);
      expect(columns.filter((column) => column.formula).map((column) => column.id)).toEqual([]);
      await expect(
        bridge.extensions!.history!.getInverse(job.tableRef.id, { operationId: mutation.operationId })
      ).rejects.toMatchObject({ code: "not_found" });
    })
  );
});
