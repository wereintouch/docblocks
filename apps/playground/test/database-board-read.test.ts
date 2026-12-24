import { describe, expect, it } from "vitest";

import { buildMoveCard } from "../src/memory-bridge/board/move";
import { boardState, buildBoardReads } from "../src/memory-bridge/board/read";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import type { MemoryRow } from "../src/memory-bridge/models";

function setup() {
  const core = buildCore({ cursorKey: "test-key" });
  const ctx = (operationId: string) => ({ operationId, issuedAt: "2026-01-01T00:00:00Z" });
  const tableId = createTable(core, { name: "Tasks" }, ctx("table")).result.id;
  const catalogId = createTable(core, { name: "Options", system: true }, ctx("catalog")).result.id;
  const table = core.tableOf(tableId);
  const catalog = core.tableOf(catalogId);
  const col = (id: string, position: number) => ({
    id,
    name: id,
    type: "text",
    position,
    nullable: true,
    revision: "1",
  });
  catalog.columns = [col("name", 0), col("color", 1)];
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
  catalog.rows = [row("open", 1, { name: "Open", color: "#123456" }), row("done", 2, { name: "Done" })];
  table.columns = [
    {
      ...col("lane", 0),
      reference: { kind: "enum", many: false, tableId: catalogId, displayColumnId: "name", colorColumnId: "color" },
    },
    { ...col("visible", 1), type: "boolean" },
  ];
  table.rows = [
    ...Array.from({ length: 12 }, (_, i) => row(`r${i + 1}`, i, { lane: "open", visible: true })),
    row("hidden", 20, { lane: "open", visible: false }),
    row("empty", 21, { lane: null, visible: true }),
  ];
  const grants = { read: true, editData: false, saveCommonView: false, managePersonalViews: true };
  const reads = buildBoardReads(core, grants);
  const query = {
    groupColumnId: "lane",
    filter: { logic: "and" as const, conditions: [{ columnId: "visible", op: "is", value: true }] },
  };
  return { core, table, catalog, tableId, grants, reads, query };
}

describe("memory board reads", () => {
  it("returns filtered counts and lane pages bound to the query, lane and head", async () => {
    const { core, table, catalog, tableId, reads, query } = setup();
    const snapshot = await reads.snapshotBoard(tableId, query);
    expect(snapshot.lanes).toEqual([
      { key: "open", label: "Open", color: "#123456", count: 12 },
      { key: "done", label: "Done", count: 0 },
      { key: null, label: "No value", count: 1 },
    ]);
    expect(boardState(core, tableId, query).rows).toHaveLength(13);
    const request = {
      query,
      key: "open",
      asOfSeq: snapshot.asOfSeq,
      queryFingerprint: snapshot.queryFingerprint,
      cursor: null,
    };
    const first = await reads.readLane(tableId, request);
    expect(first.rows.map((r) => r.id)).toEqual(Array.from({ length: 10 }, (_, i) => `r${i + 1}`));
    expect(first.nextCursor).toBeTruthy();
    const next = { ...request, cursor: first.nextCursor };
    expect((await reads.readLane(tableId, next)).rows.map((r) => r.id)).toEqual(["r11", "r12"]);
    for (const invalid of [
      { ...next, key: "done" },
      { ...next, query: { groupColumnId: "lane" } },
      { ...next, queryFingerprint: "wrong" },
    ]) {
      await expect(reads.readLane(tableId, invalid)).rejects.toMatchObject({ code: "cursor_expired" });
    }
    await expect(reads.readLane(tableId, { ...next, cursor: `${first.nextCursor}x` })).rejects.toMatchObject({
      code: "cursor_expired",
    });
    const other = setup();
    other.core.cursorKey = new TextEncoder().encode("other-key");
    await expect(other.reads.readLane(other.tableId, next)).rejects.toMatchObject({ code: "cursor_expired" });
    catalog.headSeq++;
    await expect(reads.readLane(tableId, next)).rejects.toMatchObject({ code: "cursor_expired" });
    table.headSeq++;
    await expect(reads.readLane(tableId, next)).rejects.toMatchObject({ code: "cursor_expired" });
  });

  it("sorts and filters using derived formula values", async () => {
    const { table, tableId, reads } = setup();
    table.columns.push(
      { id: "amount", name: "amount", type: "integer", position: 2, nullable: true, revision: "1" },
      {
        id: "derived",
        name: "derived",
        type: "integer",
        position: 3,
        nullable: true,
        revision: "1",
        formula: { registryVersion: "registry-1", expr: { kind: "field", columnId: "amount" } },
      }
    );
    table.rows.forEach((row, i) => {
      row.cells.amount = i;
    });
    const query = { groupColumnId: "lane", sort: [{ fieldId: "derived", direction: "desc" as const }] };
    const snapshot = await reads.snapshotBoard(tableId, query);
    const page = await reads.readLane(tableId, {
      query,
      key: "open",
      asOfSeq: snapshot.asOfSeq,
      queryFingerprint: snapshot.queryFingerprint,
      cursor: null,
    });
    expect(page.rows.slice(0, 3).map((row) => row.id)).toEqual(["hidden", "r12", "r11"]);
    expect(page.rows[1]?.cells.derived).toBe("11");
  });

  it("counts and sorts exact decimal values in lanes", async () => {
    const { table, tableId, reads } = setup();
    table.columns.push({ id: "amount", name: "amount", type: "numeric", position: 2, nullable: true, revision: "1" });
    table.rows.forEach((row) => {
      row.cells.amount = "9007199254740992";
    });
    table.rows[0]!.cells.amount = "9007199254740992.000000000000000002";
    table.rows[1]!.cells.amount = "9007199254740992.000000000000000001";
    const query = {
      groupColumnId: "lane",
      filter: {
        logic: "and" as const,
        conditions: [{ columnId: "amount", op: ">=", value: "9007199254740992.000000000000000001" }],
      },
      sort: [{ fieldId: "amount", direction: "asc" as const }],
    };
    const snapshot = await reads.snapshotBoard(tableId, query);
    expect(snapshot.lanes[0]?.count).toBe(2);
    const page = await reads.readLane(tableId, {
      query,
      key: "open",
      asOfSeq: snapshot.asOfSeq,
      queryFingerprint: snapshot.queryFingerprint,
      cursor: null,
    });
    expect(page.rows.map((row) => row.id)).toEqual(["r2", "r1"]);
  });

  it("rejects revoked reads and invalid catalogs or grouping", async () => {
    const { core, table, catalog, tableId, grants, reads, query } = setup();
    const snapshot = await reads.snapshotBoard(tableId, query);
    const move = buildMoveCard(core, grants);
    await expect(
      move(
        tableId,
        {
          rowId: "r1",
          expectedRowRevision: "1",
          query,
          queryFingerprint: snapshot.queryFingerprint,
          asOfSeq: snapshot.asOfSeq,
          toLane: "done",
          placement: { mode: "emptyLane" },
        },
        { operationId: "move", issuedAt: "2026-01-01T00:00:00Z" }
      )
    ).rejects.toMatchObject({
      code: "forbidden",
      details: { reason: "permission_denied" },
    });
    grants.read = false;
    await expect(reads.snapshotBoard(tableId, query)).rejects.toMatchObject({
      code: "not_found",
      message: "Table not found.",
    });
    await expect(
      reads.readLane(tableId, {
        query,
        key: "open",
        asOfSeq: snapshot.asOfSeq,
        queryFingerprint: snapshot.queryFingerprint,
        cursor: null,
      })
    ).rejects.toMatchObject({ code: "not_found", message: "Table not found." });
    grants.read = true;
    table.columns[0]!.reference!.many = true;
    await expect(reads.snapshotBoard(tableId, query)).rejects.toMatchObject({ code: "validation" });
    table.columns[0]!.reference!.many = false;
    catalog.columns = [];
    await expect(reads.snapshotBoard(tableId, query)).rejects.toMatchObject({ code: "validation" });
  });
});
