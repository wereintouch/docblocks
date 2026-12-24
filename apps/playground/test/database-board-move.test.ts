import { describe, expect, it } from "vitest";

import { buildMoveCard } from "../src/memory-bridge/board/move";
import { buildBoardReads } from "../src/memory-bridge/board/read";
import { batchRows, undeleteRows } from "../src/memory-bridge/bridge-rows";
import { getOperationStatus } from "../src/memory-bridge/bridge-subscribe";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import type { MemoryRow } from "../src/memory-bridge/models";

function setup() {
  const core = buildCore({ cursorKey: "test" });
  const ctx = (operationId: string) => ({ operationId, issuedAt: new Date().toISOString() });
  const tableId = createTable(core, { name: "Tasks" }, ctx("table")).result.id;
  const catalogId = createTable(core, { name: "Options", system: true }, ctx("catalog")).result.id;
  const table = core.tableOf(tableId);
  const catalog = core.tableOf(catalogId);
  const column = (id: string) => ({ id, name: id, type: "text", position: 0, nullable: true, revision: "1" });
  const row = (id: string, orderKey: number, cells: Record<string, unknown>): MemoryRow => ({
    id,
    orderKey,
    cells,
    revision: "1",
    deletedAt: null,
    deletedRevision: null,
    createdAt: "",
    updatedAt: "",
  });
  catalog.columns = [column("name")];
  catalog.rows = [row("a", 1, { name: "A" }), row("b", 2, { name: "B" })];
  table.columns = [
    { ...column("lane"), reference: { kind: "enum", many: false, tableId: catalogId } },
    column("title"),
  ];
  table.rows = [
    ...Array.from({ length: 12 }, (_, i) => row(`r${i + 1}`, i + 1, { lane: "a" })),
    row("moving", 20, { lane: "b" }),
  ];
  const grants = { read: true, editData: true, saveCommonView: false, managePersonalViews: true };
  const reads = buildBoardReads(core, grants);
  const move = buildMoveCard(core, grants);
  return { core, ctx, table, tableId, reads, move, grants };
}

describe("memory board moves", () => {
  it("moves after the tenth card before the eleventh and reverses", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const first = await reads.readLane(tableId, { query, key: "a", ...snapshot, cursor: null });
    expect(first.rows).toHaveLength(10);
    const input = {
      rowId: "moving",
      expectedRowRevision: "1",
      query,
      ...snapshot,
      toLane: "a",
      placement: { mode: "after" as const, anchorRowId: "r10" },
    };
    const receipt = await move(tableId, input, ctx("move"));
    expect(receipt.result).toEqual({ reversible: true });
    expect(await move(tableId, input, ctx("move"))).toEqual(receipt);
    await expect(move(tableId, { ...input, toLane: "b" }, ctx("move"))).rejects.toMatchObject({
      code: "idempotency_conflict",
    });
    expect(JSON.stringify(table.envelopes.at(-1))).not.toContain("groupColumnId");
    expect(JSON.stringify(await getOperationStatus(core, "move"))).not.toContain("groupColumnId");
    expect(table.rows.find((row) => row.id === "moving")!.orderKey).toBeGreaterThan(10);
    expect(table.rows.find((row) => row.id === "moving")!.orderKey).toBeLessThan(11);
    const { token } = await core.history.extension.getInverse(tableId, { operationId: "move" });
    await core.history.extension.reverse(tableId, { token }, ctx("undo"));
    expect(table.rows.find((row) => row.id === "moving")).toMatchObject({ orderKey: 20, cells: { lane: "b" } });
  });

  it("enforces sorted placement, stale snapshots and grants", async () => {
    const { ctx, table, tableId, reads, move, grants } = setup();
    const query = { groupColumnId: "lane", sort: [{ fieldId: "title", direction: "asc" as const }] };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const input = {
      rowId: "moving",
      expectedRowRevision: "1",
      query,
      ...snapshot,
      toLane: "a",
      placement: { mode: "after" as const, anchorRowId: "r10" },
    };
    await expect(move(tableId, { ...input, expectedRowRevision: "stale" }, ctx("cas"))).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(move(tableId, input, ctx("invalid"))).rejects.toMatchObject({
      code: "validation",
      details: { reason: "sorted_board_requires_keep_order" },
    });
    const sorted = { ...input, placement: { mode: "keepOrder" as const } };
    await move(tableId, sorted, ctx("sorted"));
    expect(table.rows.find((row) => row.id === "moving")!.orderKey).toBe(20);
    await expect(move(tableId, sorted, ctx("stale"))).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "stale_board_snapshot" },
    });
    grants.editData = false;
    await expect(move(tableId, sorted, ctx("forbidden"))).rejects.toMatchObject({ code: "forbidden" });
  });

  it("validates filtered origins and anchors and keeps order for an empty lane", async () => {
    const { ctx, table, tableId, reads, move } = setup();
    table.rows.find((row) => row.id === "r10")!.cells.title = "hidden";
    const query = {
      groupColumnId: "lane",
      filter: { logic: "and" as const, conditions: [{ columnId: "title", op: "empty" }] },
    };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const base = { rowId: "moving", expectedRowRevision: "1", query, ...snapshot, toLane: "a" };
    await expect(
      move(tableId, { ...base, placement: { mode: "after", anchorRowId: "r10" } }, ctx("bad-anchor"))
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      move(tableId, { ...base, rowId: "r10", placement: { mode: "after", anchorRowId: "r9" } }, ctx("bad-origin"))
    ).rejects.toMatchObject({ code: "validation" });
    await expect(move(tableId, { ...base, placement: { mode: "emptyLane" } }, ctx("not-empty"))).rejects.toMatchObject({
      code: "validation",
    });
    await move(tableId, { ...base, toLane: null, placement: { mode: "emptyLane" } }, ctx("empty"));
    expect(table.rows.find((row) => row.id === "moving")).toMatchObject({ orderKey: 20, cells: { lane: null } });
  });

  it("rebalances atomically and invalidates both forward and reverse", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    table.rows.find((row) => row.id === "r11")!.orderKey = 10 + Number.EPSILON;
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const original = table.rows.map((row) => row.orderKey);
    await move(
      tableId,
      {
        rowId: "moving",
        expectedRowRevision: "1",
        query,
        ...snapshot,
        toLane: "a",
        placement: { mode: "after", anchorRowId: "r10" },
      },
      ctx("move")
    );
    expect(table.envelopes.at(-1)).toMatchObject({ kind: "invalidate" });
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    await core.history.extension.reverse(tableId, inverse, ctx("undo"));
    expect(table.rows.map((row) => row.orderKey)).toEqual(original);
    expect(table.envelopes.at(-1)).toMatchObject({ kind: "invalidate" });
  });

  it("rejects an intervening edit to the grouping field even if reverted", async () => {
    const { core, ctx, tableId, reads, move } = setup();
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    await move(
      tableId,
      {
        rowId: "moving",
        expectedRowRevision: "1",
        query,
        ...snapshot,
        toLane: "a",
        placement: { mode: "after", anchorRowId: "r10" },
      },
      ctx("move")
    );
    batchRows(core, tableId, { ops: [{ op: "update", rowId: "moving", cells: { lane: "b" } }] }, ctx("edit"));
    batchRows(core, tableId, { ops: [{ op: "update", rowId: "moving", cells: { lane: "a" } }] }, ctx("edit-back"));
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    await expect(core.history.extension.reverse(tableId, inverse, ctx("undo"))).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("preserves unrelated edits across undo and redo and rejects order edits", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const input = {
      rowId: "moving",
      expectedRowRevision: "1",
      query,
      ...snapshot,
      toLane: "a",
      placement: { mode: "after" as const, anchorRowId: "r10" },
    };
    await move(tableId, input, ctx("move"));
    batchRows(core, tableId, { ops: [{ op: "update", rowId: "moving", cells: { title: "other" } }] }, ctx("edit"));
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    await core.history.extension.reverse(tableId, inverse, ctx("undo"));
    expect(table.rows.find((row) => row.id === "moving")!.cells).toEqual({ lane: "b", title: "other" });
    const redo = await core.history.extension.getInverse(tableId, { operationId: "undo" });
    await core.history.extension.reverse(tableId, redo, ctx("redo"));
    expect(table.rows.find((row) => row.id === "moving")!.cells).toEqual({ lane: "a", title: "other" });
    const inverseRedo = await core.history.extension.getInverse(tableId, { operationId: "redo" });
    batchRows(core, tableId, { ops: [{ op: "move", rowId: "moving", beforeRowId: "r1" }] }, ctx("reorder"));
    batchRows(core, tableId, { ops: [{ op: "move", rowId: "moving", beforeRowId: "r11" }] }, ctx("reorder-back"));
    await expect(core.history.extension.reverse(tableId, inverseRedo, ctx("conflict"))).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("rejects restoring a deleted option without consuming the inverse", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    const catalogId = table.columns[0]!.reference!.tableId;
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    await move(
      tableId,
      {
        rowId: "moving",
        expectedRowRevision: "1",
        query,
        ...snapshot,
        toLane: "a",
        placement: { mode: "after", anchorRowId: "r10" },
      },
      ctx("move")
    );
    batchRows(core, catalogId, { ops: [{ op: "delete", rowId: "b" }] }, ctx("delete-option"));
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    const before = structuredClone(table);
    await expect(core.history.extension.reverse(tableId, inverse, ctx("undo"))).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "inverse_precondition_failed" },
    });
    expect(table).toEqual(before);
    expect(await core.history.extension.getInverse(tableId, { operationId: "move" })).toEqual(inverse);
    await undeleteRows(core, catalogId, { rowIds: ["b"] }, ctx("restore-option"));
    await core.history.extension.reverse(tableId, inverse, ctx("retry"));
    expect(table.rows.find((row) => row.id === "moving")!.cells.lane).toBe("b");
  });

  it("preserves unrelated created and reordered rows across undo and redo", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    await move(
      tableId,
      {
        rowId: "moving",
        expectedRowRevision: "1",
        query,
        ...snapshot,
        toLane: "a",
        placement: { mode: "after", anchorRowId: "r10" },
      },
      ctx("move")
    );
    batchRows(
      core,
      tableId,
      {
        ops: [
          { op: "create", row: { lane: "a" }, beforeRowId: "r2" },
          { op: "move", rowId: "r1", beforeRowId: null },
        ],
      },
      ctx("other")
    );
    const others = structuredClone(table.rows.filter((row) => row.id !== "moving"));
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    await core.history.extension.reverse(tableId, inverse, ctx("undo"));
    expect(table.rows.filter((row) => row.id !== "moving")).toEqual(others);
    const redo = await core.history.extension.getInverse(tableId, { operationId: "undo" });
    await core.history.extension.reverse(tableId, redo, ctx("redo"));
    expect(table.rows.filter((row) => row.id !== "moving")).toEqual(others);
    expect(table.rows.find((row) => row.id === "moving")!.cells.lane).toBe("a");
  });

  it("rejects a collision at the historical order key", async () => {
    const { core, ctx, table, tableId, reads, move } = setup();
    table.rows.find((row) => row.id === "moving")!.orderKey = 13;
    const query = { groupColumnId: "lane" };
    const snapshot = await reads.snapshotBoard(tableId, query);
    await move(
      tableId,
      {
        rowId: "moving",
        expectedRowRevision: "1",
        query,
        ...snapshot,
        toLane: "a",
        placement: { mode: "after", anchorRowId: "r10" },
      },
      ctx("move")
    );
    batchRows(core, tableId, { ops: [{ op: "create", row: { lane: "a" } }] }, ctx("create"));
    const inverse = await core.history.extension.getInverse(tableId, { operationId: "move" });
    const before = structuredClone(table);
    await expect(core.history.extension.reverse(tableId, inverse, ctx("undo"))).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "inverse_precondition_failed" },
    });
    expect(table).toEqual(before);
  });
});
