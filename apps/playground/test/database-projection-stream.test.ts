import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx, recordingObserver } from "./database-bridge-helpers";
import { EXACT } from "./database-exact-helpers";

describe("subscription registration across profiles", () => {
  it.each([false, true])("orders reentrant commits after replay exactly once (exact: %s)", async (exact) => {
    const classic = withFormulaProjection(createMemoryDatabaseBridge());
    const handle = await classic.openProjection!(EXACT);
    const reader = exact ? handle : classic;
    const table = await handle.createTable({ name: "Initial" }, ctx());
    const observer = recordingObserver();
    let write: Promise<unknown> | undefined;
    const watch = reader.subscribeTable(
      table.result.id,
      { afterSeq: 0 },
      {
        ...observer,
        ready(info) {
          observer.ready(info);
          write = handle.renameTable(table.result.id, { name: "Updated" }, ctx());
        },
      }
    );
    await write;
    watch.unsubscribe();
    expect(observer.envelopes.map((event) => event.seq)).toEqual([1, 2]);
  });

  it.each([false, true])(
    "orders a commit from the first replay event after retained events (exact: %s)",
    async (exact) => {
      const classic = withFormulaProjection(createMemoryDatabaseBridge());
      const handle = await classic.openProjection!(EXACT);
      const reader = exact ? handle : classic;
      const table = await handle.createTable({ name: "Initial" }, ctx());
      await handle.renameTable(table.result.id, { name: "Retained" }, ctx());
      const observer = recordingObserver();
      let write: Promise<unknown> | undefined;
      const watch = reader.subscribeTable(
        table.result.id,
        { afterSeq: 0 },
        {
          ...observer,
          event(event) {
            observer.event(event);
            if (observer.envelopes.length === 1) write = handle.renameTable(table.result.id, { name: "Live" }, ctx());
          },
        }
      );
      expect(write).toBeDefined();
      await write;
      expect(observer.envelopes.map(({ seq, prevSeq }) => [seq, prevSeq])).toEqual([
        [1, null],
        [2, 1],
        [3, 2],
      ]);
      expect(observer.statuses).toEqual(["connecting", "replaying", "live"]);
      watch.unsubscribe();
    }
  );

  it("checks every restored row before committing a classic undelete", async () => {
    const classic = withFormulaProjection(createMemoryDatabaseBridge());
    const exact = await classic.openProjection!(EXACT);
    const id = (await exact.createTable({ name: "Rows" }, ctx())).result.id;
    const column = (
      await exact.createColumn(id, { column: { name: "Amount", position: 0, type: "numeric", nullable: true } }, ctx())
    ).result.id;
    const values = ["2.5", "9".repeat(1000)];
    const rows = (
      await exact.batchRows(id, { ops: values.map((value) => ({ op: "create", row: { [column]: value } })) }, ctx())
    ).result.rows;
    const rowIds = rows.map((row) => row.id);
    const removed = await exact.batchRows(id, { ops: rowIds.map((rowId) => ({ op: "delete", rowId })) }, ctx());
    await expect(classic.undeleteRows(id, { rowIds }, ctx())).rejects.toMatchObject({ code: "protocol_mismatch" });
    expect((await classic.snapshotTable(id, {})).page).toMatchObject({ asOfSeq: removed.committedSeq, rows: [] });
    const restored = await exact.undeleteRows(id, { rowIds }, ctx());
    expect(restored.result.rows.map((row) => row.cells[column])).toEqual(values);
  });

  it("refuses a deleted formula preimage even after the schema becomes compatible again", async () => {
    const classic = withFormulaProjection(createMemoryDatabaseBridge());
    const exact = await classic.openProjection!(EXACT);
    const id = (await exact.createTable({ name: "Archive" }, ctx())).result.id;
    await exact.extensions!.formulas!.saveFormula(
      id,
      {
        name: "Total",
        expr: { kind: "literal", type: "integer", value: "2" },
        registryVersion: "registry-1",
        expectedSchemaRevision: (await exact.describeTable(id)).schemaRevision,
      },
      ctx()
    );
    const { columns, page } = await exact.snapshotTable(id, {});
    const column = columns[0]!;
    const deleted = await exact.deleteColumn(id, column.id, ctx());
    expect((await classic.describeTable(id)).columns).toEqual([]);
    const observer = recordingObserver();
    const errors: unknown[] = [];
    classic
      .subscribeTable(id, { afterSeq: page.asOfSeq }, { ...observer, error: (error) => errors.push(error) })
      .unsubscribe();
    expect(observer.envelopes).toEqual([]);
    expect(errors).toMatchObject([{ code: "protocol_mismatch" }]);
    await expect(classic.getOperationStatus(deleted.operationId)).rejects.toMatchObject({ code: "protocol_mismatch" });
    await expect(classic.restoreDeletedColumn(id, column.id, ctx())).rejects.toMatchObject({
      code: "protocol_mismatch",
    });
    expect((await exact.snapshotTable(id, {})).page.asOfSeq).toBe(deleted.committedSeq);
  });
});
