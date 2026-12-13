import type { BatchOp, ConversionTarget } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { batchRows, undeleteRows } from "../src/memory-bridge/bridge-rows";
import { createColumn, updateColumn } from "../src/memory-bridge/bridge-schema";
import { snapshotTable } from "../src/memory-bridge/bridge-snapshot";
import { getOperationStatus, subscribeTable } from "../src/memory-bridge/bridge-subscribe";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildConversions } from "../src/memory-bridge/conversion-engine";
import { buildCore } from "../src/memory-bridge/core";
import { createFormulasExtension } from "../src/memory-bridge/formulas";
import type { MemoryBridgeOptions } from "../src/memory-bridge/models";
import { ctx, recordingObserver } from "./database-bridge-helpers";

const INVALID_VALUES = { code: "validation", details: { reason: "invalid_conversion_values" } };
const STALE = { code: "conflict", details: { reason: "stale_conversion_preview" } };
const INVERSE_CONFLICT = { code: "conflict", details: { reason: "inverse_precondition_failed" } };

function seed(values: unknown[], type = "text", options?: MemoryBridgeOptions) {
  const core = buildCore(options);
  const conversions = buildConversions(core);
  const tableId = createTable(core, { name: "Conversion" }, ctx()).result.id;
  const addColumn = (name: string, type: string, position: number) =>
    createColumn(core, tableId, { column: { name, type, position, nullable: true } }, ctx()).result.id;
  const label = addColumn("Label", "text", 0);
  const column = addColumn("Code", type, 1);
  const batch = (...ops: BatchOp[]) => batchRows(core, tableId, { ops }, ctx());
  const rows = batch(
    ...values.map((value, i): BatchOp => ({ op: "create", row: { [column]: value, [label]: `${i}` } }))
  ).result.rows;
  const history = core.history.extension;
  return {
    core,
    tableId,
    column,
    label,
    rows,
    addColumn,
    batch,
    read: () => snapshotTable(core, tableId, {}, true),
    rename: (name: string) => updateColumn(core, tableId, column, { name }, ctx()),
    options: (columnId = column) => conversions.getConversionOptions(tableId, columnId),
    preview: (type: ConversionTarget["type"], timezone?: string, columnId = column) =>
      conversions.previewConversion(tableId, columnId, { target: { type }, timezone }),
    apply: (previewId: string, mutation = ctx()) =>
      conversions.applyConversion(tableId, column, { previewId }, mutation),
    inverse: (operationId: string) => history.getInverse(tableId, { operationId }),
    reverse: (token: string, mutation = ctx()) => history.reverse(tableId, { token }, mutation),
    restore: (rowId: string) => undeleteRows(core, tableId, { rowIds: [rowId] }, ctx()),
  };
}

describe("memory bridge scalar conversions", () => {
  it("rejects all invalid rows, commits once on retry, and undoes exact text without erasing unrelated writes", async () => {
    const h = seed(["001", "bad"]);
    const before = await h.read();
    const observer = recordingObserver();
    const start = { afterSeq: before.page.asOfSeq };
    const subscription = subscribeTable(h.core, h.tableId, start, observer, true);
    const invalid = await h.preview("integer");
    expect(invalid).toMatchObject({
      columnRevision: before.columns[1]?.revision,
      asOfSeq: before.page.asOfSeq,
      invalidCount: 1,
      issues: [{ rowId: h.rows[1]?.id, reason: "invalid_integer" }],
    });
    await expect(h.apply(invalid.previewId)).rejects.toMatchObject(INVALID_VALUES);
    expect(await h.read()).toEqual(before);
    expect(observer.envelopes).toEqual([]);

    h.batch({ op: "update", rowId: h.rows[1]!.id, cells: { [h.column]: "002" } });
    const valid = await h.preview("integer");
    expect(valid.samples.map(({ before, after }) => [before, after])).toEqual([
      ["001", "1"],
      ["002", "2"],
    ]);
    const operation = ctx();
    const applied = await h.apply(valid.previewId, operation);
    expect(applied.result).toEqual({ reversible: true });
    expect((await h.read()).columns[1]).toMatchObject({ id: h.column, name: "Code", position: 1, type: "integer" });
    expect(await h.apply(valid.previewId, operation)).toEqual(applied);
    await expect(h.apply(invalid.previewId, operation)).rejects.toMatchObject({ code: "idempotency_conflict" });
    expect(await getOperationStatus(h.core, operation.operationId)).toEqual({ state: "committed", receipt: applied });

    h.batch({ op: "update", rowId: h.rows[0]!.id, cells: { [h.label]: "edited" } });
    h.addColumn("Unrelated", "boolean", 0);
    const { token } = await h.inverse(applied.operationId);
    const reversal = ctx();
    const undone = await h.reverse(token, reversal);
    expect(await h.reverse(token, reversal)).toEqual(undone);
    const restored = await h.read();
    expect(restored.columns.find(({ id }) => id === h.column)).toMatchObject({ type: "text", position: 2 });
    expect(restored.page.rows[0]?.cells).toEqual({ [h.column]: "001", [h.label]: "edited" });
    await h.reverse((await h.inverse(undone.operationId)).token);
    expect((await h.read()).page.rows[0]?.cells[h.column]).toBe("1");
    const replay = recordingObserver();
    subscribeTable(h.core, h.tableId, start, replay, true).unsubscribe();
    expect(replay.envelopes).toEqual(observer.envelopes);
    expect(observer.envelopes.filter(({ operationId }) => operationId === applied.operationId)).toHaveLength(1);
    const conversionEnvelope = replay.envelopes.find(({ operationId }) => operationId === applied.operationId);
    expect(conversionEnvelope?.receipt).toEqual(applied);
    expect(JSON.stringify(conversionEnvelope)).not.toContain(token);
    expect(JSON.stringify(conversionEnvelope)).not.toContain('"001"');
    subscription.unsubscribe();
  });

  it("recovers a committed conversion and its inverse after a lost reply", async () => {
    let loseReply = false;
    const h = seed(["001"], "text", {
      onCommit: () => {
        if (loseReply) throw new Error("Reply lost");
      },
    });
    const preview = await h.preview("integer");
    const operation = ctx();
    loseReply = true;
    await expect(h.apply(preview.previewId, operation)).rejects.toThrow("Reply lost");
    const status = await getOperationStatus(h.core, operation.operationId);
    expect(status.state).toBe("committed");
    if (status.state !== "committed") throw new Error("Expected a committed conversion.");
    expect(await h.apply(preview.previewId, operation)).toEqual(status.receipt);
    loseReply = false;
    await h.reverse((await h.inverse(operation.operationId)).token);
    expect((await h.read()).page.rows[0]?.cells[h.column]).toBe("001");
  });

  it("undoes and redoes successive conversions with new wire revisions", async () => {
    const h = seed(["001"]);
    const first = await h.apply((await h.preview("integer")).previewId);
    const second = await h.apply((await h.preview("numeric")).previewId);
    const reverse = async (id: string) => h.reverse((await h.inverse(id)).token);
    const undoSecond = await reverse(second.operationId);
    expect((await h.read()).columns[1]).toMatchObject({ type: "integer" });
    const undoFirst = await reverse(first.operationId);
    expect((await h.read()).page.rows[0]?.cells[h.column]).toBe("001");
    const redoFirst = await reverse(undoFirst.operationId);
    const redoSecond = await reverse(undoSecond.operationId);
    expect((await h.read()).columns[1]).toMatchObject({ type: "numeric" });
    expect(
      new Set([first, second, undoSecond, undoFirst, redoFirst, redoSecond].map((r) => r.revisions[h.column])).size
    ).toBe(6);
  });

  it("rejects an inverse atomically after a converted cell or column is edited", async () => {
    const h = seed(["01", "02"]);
    const applied = await h.apply((await h.preview("integer")).previewId);
    const { token } = await h.inverse(applied.operationId);
    h.batch({ op: "update", rowId: h.rows[1]!.id, cells: { [h.column]: "9" } });
    const before = await h.read();
    await expect(h.reverse(token)).rejects.toMatchObject(INVERSE_CONFLICT);
    expect(await h.read()).toEqual(before);
    const j = seed(["01"]);
    const receipt = await j.apply((await j.preview("integer")).previewId);
    await j.rename("Changed");
    const renamed = await j.read();
    await expect(j.reverse((await j.inverse(receipt.operationId)).token)).rejects.toMatchObject(INVERSE_CONFLICT);
    expect(await j.read()).toEqual(renamed);
  });

  it("binds previews to the public head and expected column revision and rejects expired previews", async () => {
    const h = seed(["001"]);
    const first = await h.preview("integer");
    h.batch({ op: "update", rowId: h.rows[0]!.id, cells: { [h.label]: "edited" } });
    await expect(h.apply(first.previewId)).rejects.toMatchObject(STALE);
    const current = await h.preview("integer");
    await expect(h.apply(current.previewId, { ...ctx(), expectedRevision: "not-current" })).rejects.toMatchObject(
      STALE
    );
    try {
      vi.setSystemTime(new Date(Date.now() + 60 * 60 * 1000));
      await expect(h.apply(current.previewId)).rejects.toMatchObject(STALE);
      expect((await h.read()).columns[1]?.type).toBe("text");
    } finally {
      vi.useRealTimers();
    }
  });

  it("counts invalid values past the sample window and rejects fractional and overflowing BIGINT casts", async () => {
    const h = seed(
      ["-9223372036854775808", ...Array.from({ length: 110 }, () => "9007199254740993"), "0.01", "9223372036854775808"],
      "numeric"
    );
    const result = await h.preview("integer");
    expect(result.invalidCount).toBe(2);
    expect(result.samples[0]).toMatchObject({ before: "-9223372036854775808", after: "-9223372036854775808" });
    expect(result.issues.map(({ reason }) => reason)).toEqual(["invalid_integer", "numeric_overflow"]);
    await expect(h.apply(result.previewId)).rejects.toMatchObject(INVALID_VALUES);
  });

  it("preserves exact decimal tombstones across restore, Undo and Redo with stable order and nulls", async () => {
    const h = seed(["9007199254740993", "0.666666666666666667", null, undefined]);
    const tombstone = h.rows[1]!;
    h.batch({ op: "delete", rowId: tombstone.id, expectedRevision: tombstone.revision });
    const receipt = await h.apply((await h.preview("numeric")).previewId);
    const restored = await h.restore(tombstone.id);
    expect(restored.result.rows[0]).toMatchObject({
      orderKey: tombstone.orderKey,
      cells: { [h.column]: "0.666666666666666667" },
    });
    const undone = await h.reverse((await h.inverse(receipt.operationId)).token);
    await h.reverse((await h.inverse(undone.operationId)).token);
    const { page } = await h.read();
    expect(page.rows.map(({ cells }) => cells[h.column])).toEqual([
      "9007199254740993",
      "0.666666666666666667",
      null,
      undefined,
    ]);
    expect(Object.hasOwn(page.rows[3]!.cells, h.column)).toBe(false);
  });

  it("blocks bad tombstones and refuses to discard data in a newly added row on Undo", async () => {
    const h = seed(["01", "bad"]);
    h.batch({ op: "delete", rowId: h.rows[1]!.id });
    const invalid = await h.preview("integer");
    expect(invalid.invalidCount).toBe(1);
    await expect(h.apply(invalid.previewId)).rejects.toMatchObject(INVALID_VALUES);
    const j = seed(["001"]);
    const applied = await j.apply((await j.preview("integer")).previewId);
    j.batch({ op: "create", row: { [j.column]: "2" } });
    const before = await j.read();
    await expect(j.reverse((await j.inverse(applied.operationId)).token)).rejects.toMatchObject(INVERSE_CONFLICT);
    expect(await j.read()).toEqual(before);
  });

  it("offers only applicable scalar targets and parses complete ASCII input", async () => {
    const h = seed(["true", "1", "TRUE", "false\n", null]);
    expect((await h.options()).targets.map(({ type }) => type).sort()).toEqual([
      "boolean",
      "date",
      "enum",
      "integer",
      "numeric",
      "timestamptz",
    ]);
    expect((await h.preview("boolean")).invalidCount).toBe(3);
    const json = h.addColumn("Payload", "json", 2);
    expect((await h.options(json)).targets).toEqual([]);
    await expect(h.preview("text", undefined, json)).rejects.toMatchObject({ code: "validation" });
  });

  it("preserves offset-bearing microseconds and requires an unambiguous exact local midnight", async () => {
    const h = seed(["2024-02-29T00:00:00.123456+05:30", "2024-02-29T00:00:00Z\n"]);
    const instant = await h.preview("timestamptz");
    expect(instant.invalidCount).toBe(1);
    expect(instant.samples[0]?.after).toBe("2024-02-28T18:30:00.123456Z");
    const date = seed(["2024-02-29"], "date");
    await expect(date.preview("timestamptz")).rejects.toMatchObject({ code: "validation" });
    await expect(date.preview("timestamptz", "No/Such_Zone")).rejects.toMatchObject({ code: "validation" });
    const zoned = await date.preview("timestamptz", "Asia/Kolkata");
    expect(zoned.samples[0]?.after).toBe("2024-02-28T18:30:00Z");
    await date.apply(zoned.previewId);
    expect((await date.preview("date", "Asia/Kolkata")).samples[0]?.after).toBe("2024-02-29");
    expect((await date.preview("date", "UTC")).invalidCount).toBe(1);
    expect((await seed(["2011-12-30"], "date").preview("timestamptz", "Pacific/Apia")).invalidCount).toBe(1);
    expect((await seed(["2020-11-01"], "date").preview("timestamptz", "America/Havana")).invalidCount).toBe(1);
  });

  it("reports compatible and blocking formula dependencies, with computed reads refreshed after conversion", async () => {
    const h = seed(["001"]);
    const formulas = createFormulasExtension(h.core);
    const expr = { kind: "call", fn: "is_empty", args: [{ kind: "field", columnId: h.column }] } as const;
    const formula = await formulas.saveFormula(
      h.tableId,
      { name: "Empty", expr, registryVersion: "registry-1", expectedSchemaRevision: (await h.read()).schemaRevision },
      ctx()
    );
    const [formulaId] = Object.keys(formula.revisions);
    const valid = await h.preview("integer");
    expect(valid.dependencies).toEqual([{ kind: "formula", columnId: formulaId, blocking: false }]);
    const applied = await h.apply(valid.previewId);
    expect((await h.read()).page.rows[0]?.cells[formulaId!]).toBe(false);
    await formulas.saveFormula(
      h.tableId,
      {
        columnId: formulaId,
        name: "Copy",
        expr: { kind: "field", columnId: h.column },
        registryVersion: "registry-1",
        expectedSchemaRevision: (await h.read()).schemaRevision,
      },
      ctx()
    );
    const blocked = await h.preview("text");
    expect(blocked.dependencies).toEqual([{ kind: "formula", columnId: formulaId, blocking: true }]);
    const before = await h.read();
    await expect(h.apply(blocked.previewId)).rejects.toMatchObject({
      code: "validation",
      details: { reason: "formula_dependency" },
    });
    await expect(h.reverse((await h.inverse(applied.operationId)).token)).rejects.toMatchObject(INVERSE_CONFLICT);
    expect(await h.read()).toEqual(before);
  });
});
