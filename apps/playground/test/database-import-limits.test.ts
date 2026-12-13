// @vitest-environment jsdom
import { File } from "node:buffer";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { EXACT } from "./database-exact-helpers";
import { workbookFile } from "./import-workbook";

type Shape = [number, number];
interface Boundary {
  given: {
    bridgeMaxRequestBytes: number;
    limits: Record<string, number>;
    boundaryInputs: {
      maxFileBytes: { at: number; over: number };
      maxExpandedBytes: { fileBytes: number; atChunks: number[]; overAdditionalChunk: number };
    } & Record<"maxRows" | "maxColumns" | "maxCells", { at: Shape; over: Shape }>;
  };
  then: { overErrorsByLimit: Record<string, unknown> };
}
const fixture = JSON.parse(readFileSync("../../packages/react-ui/conformance/dbx-v1/X02.json", "utf8")) as {
  cases: Boundary[];
};
const { given, then } = fixture.cases[6]!;
const inputs = given.boundaryInputs;
async function stand() {
  const onCommit = vi.fn();
  const memory = createMemoryDatabaseBridge({ onCommit });
  const bridge = await withFormulaProjection(memory, true).openProjection!(EXACT);
  expect((await bridge.describeProtocol()).limits.maxRequestBytes).toBe(given.bridgeMaxRequestBytes);
  const imports = bridge.extensions!.imports!;
  return {
    async preview(file: globalThis.File) {
      const source = await imports.stageImport(file, crypto.randomUUID());
      expect(source.limits).toEqual(given.limits);
      return imports.previewImport(source.sourceId, source.defaults);
    },
    async empty() {
      expect(await bridge.listTables()).toEqual([]);
      expect(await imports.listImports()).toEqual([]);
      expect(memory.captureSnapshot().tables).toEqual([]);
      expect(onCommit).not.toHaveBeenCalled();
    },
  };
}

describe("independent import budgets", () => {
  it("stages a full-size upload independently of the table request budget", async () => {
    const { preview, empty } = await stand();
    const file = (bytes: number) => new File(['[{"a":1}]'.padEnd(bytes)], "items.json") as globalThis.File;
    expect((await preview(file(inputs.maxFileBytes.at))).totals.createdRows).toBe(1);
    await expect(preview(file(inputs.maxFileBytes.over))).rejects.toMatchObject(then.overErrorsByLimit.maxFileBytes!);
    await empty();
  }, 30000);
  it("counts even unselected archive parts and stops at the first excess chunk", async () => {
    const { preview, empty } = await stand();
    const { atChunks, fileBytes, overAdditionalChunk } = inputs.maxExpandedBytes;
    const size = atChunks.reduce((a, b) => a + b, 0);
    const file = (expanded: number) =>
      workbookFile({ sheets: { Data: { cells: { A1: "Code", A2: "00123" } } } }, expanded, fileBytes);
    const at = file(size);
    expect(at.size).toBe(fileBytes);
    expect((await preview(at)).totals.createdRows).toBe(1);
    const cancel = vi.spyOn(ReadableStreamDefaultReader.prototype, "cancel");
    try {
      await expect(preview(file(size + overAdditionalChunk))).rejects.toMatchObject(
        then.overErrorsByLimit.maxExpandedBytes!
      );
      expect(cancel).toHaveBeenCalledTimes(1);
    } finally {
      cancel.mockRestore();
    }
    await empty();
  }, 60000);
  it.each(["maxRows", "maxColumns", "maxCells"] as const)(
    "previews the complete %s boundary",
    async (key) => {
      const { preview, empty } = await stand();
      const file = ([rows, columns]: Shape) =>
        new File(
          [
            Array.from({ length: columns }, (_, i) => `c${i}`).join(","),
            "\n",
            ("x,".repeat(columns - 1) + "x\n").repeat(rows),
          ],
          "data.csv"
        ) as globalThis.File;
      const { at, over } = inputs[key];
      const result = await preview(file(at));
      expect(result.totals).toEqual({ dataRows: at[0], createdRows: at[0], skippedRows: 0, skippedCells: 0 });
      expect(result.columns).toHaveLength(at[1]);
      await expect(preview(file(over))).rejects.toMatchObject(then.overErrorsByLimit[key]!);
      await empty();
    },
    30000
  );
});
