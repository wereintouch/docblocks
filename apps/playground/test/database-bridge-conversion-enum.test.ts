import type { BatchOp, ColumnCreateInput, ConversionTarget } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { batchRows, undeleteRows } from "../src/memory-bridge/bridge-rows";
import { createColumn } from "../src/memory-bridge/bridge-schema";
import { snapshotTable } from "../src/memory-bridge/bridge-snapshot";
import { subscribeTable } from "../src/memory-bridge/bridge-subscribe";
import { createTable, listTables } from "../src/memory-bridge/bridge-tables";
import { buildConversions } from "../src/memory-bridge/conversion-engine";
import { buildCore } from "../src/memory-bridge/core";
import { createFormulasExtension } from "../src/memory-bridge/formulas";
import { ctx, recordingObserver } from "./database-bridge-helpers";

const SINGLE = { type: "enum", many: false } as const;
const MULTI = { type: "enum", many: true } as const;
const TEXT = { type: "text" } as const;
const INVALID_VALUES = { code: "validation", details: { reason: "invalid_conversion_values" } };
const INVERSE_CONFLICT = { code: "conflict", details: { reason: "inverse_precondition_failed" } };

function seed(values: unknown[], options?: { many: boolean }) {
  const core = buildCore();
  const conversions = buildConversions(core);
  const tableId = createTable(core, { name: "Tasks" }, ctx()).result.id;
  const addColumn = (input: Partial<ColumnCreateInput> = {}) =>
    createColumn(
      core,
      tableId,
      {
        column: { name: "Code", type: "text", position: 0, nullable: true },
        ...input,
      },
      ctx()
    ).result;
  const source =
    options === undefined
      ? addColumn()
      : addColumn({
          column: {
            name: "Code",
            type: "text",
            position: 0,
            nullable: true,
            reference: { kind: "enum", many: options.many },
          },
          enumOptions: [{ name: "Open", color: "#001122" }, { name: "Closed" }],
        });
  const ref = source.reference;
  const catalog = ref === undefined ? [] : core.tableOf(ref.tableId).rows;
  const batch = (...ops: BatchOp[]) => batchRows(core, tableId, { ops }, ctx());
  const column = source.id;
  const rows = batch(
    ...values.map((cell): BatchOp => ({
      op: "create",
      row: {
        [column]: typeof cell === "function" ? cell(catalog.map(({ id }) => id)) : cell,
      },
    }))
  ).result.rows;
  const read = () => snapshotTable(core, tableId, {}, true);
  const history = core.history.extension;
  return {
    core,
    tableId,
    column,
    ref,
    rows,
    read,
    batch,
    addColumn,
    readValues: async () => (await read()).page.rows.map(({ cells }) => cells[column]),
    readColumn: async () => (await read()).columns.find(({ id }) => id === column)!,
    changeCatalog: (...ops: BatchOp[]) => batchRows(core, ref!.tableId, { ops }, ctx()),
    options: () => conversions.getConversionOptions(tableId, column),
    preview: (target: ConversionTarget) => conversions.previewConversion(tableId, column, { target }),
    apply: (previewId: string, operation = ctx()) =>
      conversions.applyConversion(tableId, column, { previewId }, operation),
    reverse: async (operationId: string) =>
      history.reverse(tableId, { token: (await history.getInverse(tableId, { operationId })).token }, ctx()),
  };
}

const firstOption = ([first]: string[]) => first;
const allOptions = (ids: string[]) => ids;

describe("memory bridge enum conversions", () => {
  it("creates one hidden choice per exact distinct string and uses labels, not IDs, when converting back", async () => {
    const labels = ["Open", "open", " Open ", " ", "", "Open", null, undefined];
    const h = seed(labels);
    expect((await h.options()).targets).toContainEqual({ ...SINGLE, policy: "strict" });
    await expect(h.preview(MULTI)).rejects.toMatchObject({ code: "validation" });
    const preview = await h.preview({ type: "enum" });
    expect(preview.invalidCount).toBe(0);
    expect(preview.samples.map(({ before }) => before)).toEqual([...labels.slice(0, -1), null]);
    expect(await listTables(h.core)).toHaveLength(1);
    expect(h.core.tables.size).toBe(1);
    const observer = recordingObserver();
    const stream = subscribeTable(h.core, h.tableId, { afterSeq: preview.asOfSeq }, observer);
    try {
      const op = ctx();
      const result = await h.apply(preview.previewId, op);
      expect(await h.apply(preview.previewId, op)).toEqual(result);
      expect(observer.envelopes).toHaveLength(1);
      expect(result.result).toEqual({ reversible: true });
      const column = await h.readColumn();
      expect(column).toMatchObject({
        id: h.column,
        name: "Code",
        position: 0,
        reference: { kind: "enum", many: false },
      });
      const ref = column.reference!;
      expect(await listTables(h.core)).toHaveLength(1);
      const catalog = await snapshotTable(h.core, ref.tableId, {});
      expect(catalog.page.rows.map(({ cells }) => cells[ref.displayColumnId!])).toEqual(labels.slice(0, 5));
      const [a, b, c, d, e] = catalog.page.rows.map(({ id }) => id);
      expect(await h.readValues()).toEqual([a, b, c, d, e, a, null, undefined]);
      expect(preview.samples.map(({ after }) => after)).toEqual([a, b, c, d, e, a, null, null]);
      const back = await h.preview(TEXT);
      expect(back.samples[0]).toMatchObject({ before: a, after: "Open" });
      await h.apply(back.previewId);
      expect((await h.readColumn()).reference).toBeUndefined();
      expect(await h.readValues()).toEqual(labels);
    } finally {
      stream.unsubscribe();
    }
  });

  it("creates no options for null or missing cells and publishes no catalog for invalid text", async () => {
    const invalid = seed(["A", false]);
    const rejected = await invalid.preview(SINGLE);
    expect(rejected).toMatchObject({ invalidCount: 1, issues: [{ rowId: invalid.rows[1]?.id }] });
    await expect(invalid.apply(rejected.previewId)).rejects.toMatchObject(INVALID_VALUES);
    expect(invalid.core.tables.size).toBe(1);

    const empty = seed([null, undefined]);
    await empty.apply((await empty.preview(SINGLE)).previewId);
    const { reference } = await empty.readColumn();
    expect((await snapshotTable(empty.core, reference!.tableId, {})).page.rows).toEqual([]);
    expect(await empty.readValues()).toEqual([null, undefined]);
  });

  it("shares the catalog across cardinality changes and reverses the full chain without touching other data", async () => {
    const h = seed(["A", null, undefined]);
    const first = await h.apply((await h.preview(SINGLE)).previewId);
    const single = await h.readColumn();
    const [option] = await h.readValues();
    expect((await h.options()).targets).toEqual(
      expect.arrayContaining([
        { ...MULTI, policy: "strict" },
        { ...TEXT, policy: "strict" },
      ])
    );
    const second = await h.apply((await h.preview(MULTI)).previewId);
    expect((await h.readColumn()).reference).toEqual({ ...single.reference, many: true });
    expect(await h.readValues()).toEqual([[option], null, undefined]);
    await expect(h.preview(TEXT)).rejects.toMatchObject({ code: "validation" });
    const third = await h.apply((await h.preview(SINGLE)).previewId);
    expect((await h.readColumn()).reference).toEqual(single.reference);
    const unrelated = h.addColumn({ column: { name: "Notes", type: "text", position: 0, nullable: true } });
    const rowId = h.rows[0]!.id;
    h.batch({ op: "update", rowId, cells: { [unrelated.id]: "leave this alone" } });
    const rowBefore = (await h.read()).page.rows[0];
    const undoThird = await h.reverse(third.operationId);
    expect(await h.readValues()).toEqual([[option], null, undefined]);
    const undoSecond = await h.reverse(second.operationId);
    expect(await h.readValues()).toEqual([option, null, undefined]);
    const undoFirst = await h.reverse(first.operationId);
    expect(await h.readValues()).toEqual(["A", null, undefined]);
    await h.reverse(undoFirst.operationId);
    await h.reverse(undoSecond.operationId);
    await h.reverse(undoThird.operationId);
    expect((await h.readColumn()).reference).toEqual(single.reference);
    expect(await h.readValues()).toEqual([option, null, undefined]);
    expect((await h.read()).columns[0]).toEqual(unrelated);
    expect((await h.read()).page.rows[0]).toMatchObject({
      orderKey: rowBefore?.orderKey,
      cells: { [unrelated.id]: "leave this alone" },
    });
  });

  it("blocks a multi-value tombstone and restores an empty array exactly after reversal", async () => {
    const h = seed([[], allOptions, ([id]: string[]) => [id]], { many: true });
    const tombstone = h.rows[1]!;
    h.batch({ op: "delete", rowId: tombstone.id });
    const blocked = await h.preview(SINGLE);
    expect(blocked).toMatchObject({ invalidCount: 1, issues: [{ rowId: tombstone.id }] });
    const before = await h.read();
    await expect(h.apply(blocked.previewId)).rejects.toMatchObject(INVALID_VALUES);
    expect(await h.read()).toEqual(before);
    await undeleteRows(h.core, h.tableId, { rowIds: [tombstone.id] }, ctx());
    h.batch({ op: "update", rowId: tombstone.id, cells: { [h.column]: [] } });
    h.batch({ op: "delete", rowId: tombstone.id });
    const receipt = await h.apply((await h.preview(SINGLE)).previewId);
    expect((await h.readColumn()).reference).toEqual({ ...h.ref, many: false });
    await undeleteRows(h.core, h.tableId, { rowIds: [tombstone.id] }, ctx());
    expect((await h.readValues()).slice(0, 2)).toEqual([null, null]);
    await h.reverse(receipt.operationId);
    expect((await h.readValues()).slice(0, 2)).toEqual([[], []]);
  });

  it("rejects a stale label preview and does not restore a link to a removed option", async () => {
    const h = seed([firstOption], { many: false });
    const [option] = (await h.readValues()) as string[];
    const preview = await h.preview(TEXT);
    h.changeCatalog({ op: "update", rowId: option!, cells: { [h.ref!.displayColumnId!]: "Renamed " } });
    await expect(h.apply(preview.previewId)).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "stale_conversion_preview" },
    });
    const fresh = await h.preview(TEXT);
    expect(fresh.samples[0]?.after).toBe("Renamed ");
    const receipt = await h.apply(fresh.previewId);
    h.changeCatalog({ op: "delete", rowId: option! });
    const before = await h.read();
    await expect(h.reverse(receipt.operationId)).rejects.toMatchObject(INVERSE_CONFLICT);
    expect(await h.read()).toEqual(before);
  });

  it("blocks text to enum when a formula needs the text field without creating a catalog", async () => {
    const h = seed(["A"]);
    const formula = await createFormulasExtension(h.core).saveFormula(
      h.tableId,
      {
        name: "Empty",
        expr: { kind: "call", fn: "is_empty", args: [{ kind: "field", columnId: h.column }] },
        registryVersion: "registry-1",
        expectedSchemaRevision: (await h.read()).schemaRevision,
      },
      ctx()
    );
    const [columnId] = Object.keys(formula.revisions);
    const before = await h.read();
    const blocked = await h.preview(SINGLE);
    expect(blocked.dependencies).toEqual([{ kind: "formula", columnId, blocking: true }]);
    await expect(h.apply(blocked.previewId)).rejects.toMatchObject({
      code: "validation",
      details: { reason: "formula_dependency" },
    });
    expect(await h.read()).toEqual(before);
    expect(h.core.tables.size).toBe(1);
  });
});
