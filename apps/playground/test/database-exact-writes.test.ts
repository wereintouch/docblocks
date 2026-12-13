import { describe, expect, it } from "vitest";

import { buildMoveCard } from "../src/memory-bridge/board/move";
import { batchRows } from "../src/memory-bridge/bridge-rows";
import { createTable } from "../src/memory-bridge/bridge-tables";
import { buildCore } from "../src/memory-bridge/core";
import { exactNumberText, validateExactNumber } from "../src/memory-bridge/exact-number";
import { ctx } from "./database-bridge-helpers";

function setup() {
  const core = buildCore({ cursorKey: "test" });
  const tableId = createTable(core, { name: "Numbers" }, ctx()).result.id;
  const table = core.tableOf(tableId);
  table.columns = ["integer", "numeric"].map((type, position) => ({
    id: type,
    name: type,
    type,
    position,
    nullable: true,
    revision: "1",
  }));
  return { core, table, tableId };
}

describe("exact row writes", () => {
  it("accepts canonical strings and null, and rolls back malformed or overflowing values", () => {
    const { core, table, tableId } = setup();
    const write = (value: unknown) =>
      batchRows(
        core,
        tableId,
        {
          ops: [{ op: "create", row: { integer: value, numeric: "0.01" }, beforeRowId: null }],
        },
        ctx(),
        true
      );
    expect(write("9223372036854775807").result.rows[0]?.cells.integer).toBe("9223372036854775807");
    expect(write(null).result.rows[0]?.cells.integer).toBeNull();
    for (const value of [1, "-0", "01", "1e2", " 1", {}, []]) {
      expect(() => write(value)).toThrow(
        expect.objectContaining({ code: "validation", details: { reason: "invalid_scalar" } })
      );
    }
    expect(() => write("9223372036854775808")).toThrow(
      expect.objectContaining({ code: "validation", details: { reason: "numeric_overflow" } })
    );
    expect(table.rows).toHaveLength(2);
  });

  it("validates updates atomically and keeps existing cells on failure", () => {
    const { core, table, tableId } = setup();
    const row = batchRows(
      core,
      tableId,
      { ops: [{ op: "create", row: { numeric: "1.25" }, beforeRowId: null }] },
      ctx(),
      true
    ).result.rows[0]!;
    expect(() =>
      batchRows(
        core,
        tableId,
        {
          ops: [
            { op: "update", rowId: row.id, cells: { numeric: "2.5" } },
            { op: "update", rowId: row.id, cells: { numeric: 2 } },
          ],
        },
        ctx(),
        true
      )
    ).toThrow(expect.objectContaining({ details: { reason: "invalid_scalar" } }));
    expect(table.rows[0]?.cells.numeric).toBe("1.25");
    expect(table.rows[0]?.revision).toBe(row.revision);
  });

  it("rejects unrepresentable classic cells before publishing a receipt or changing the table", () => {
    const { core, table, tableId } = setup();
    const before = table.headSeq;
    for (const numeric of ["abc", "9".repeat(1000), true, [], ""]) {
      const op = ctx();
      expect(() => batchRows(core, tableId, { ops: [{ op: "create", row: { numeric } }] }, op)).toThrow(
        expect.objectContaining({ code: "validation" })
      );
      expect(core.idempotency.has(op.operationId)).toBe(false);
    }
    expect(table.rows).toEqual([]);
    expect(table.headSeq).toBe(before);
  });

  it("rejects malformed retries even when classic cached the same payload", () => {
    const { core, tableId } = setup();
    const input = { ops: [{ op: "create" as const, row: { integer: 5 }, beforeRowId: null }] };
    const context = ctx();
    batchRows(core, tableId, input, context);
    expect(() => batchRows(core, tableId, input, context, true)).toThrow();
  });

  it("reports numeric grammar and scale separately and expands classic exponents", () => {
    for (const value of ["1.0", "-0", "1e2", "1\n", 1]) {
      expect(() => validateExactNumber("numeric", value, "invalid_filter")).toThrow(
        expect.objectContaining({ code: "invalid_filter", details: { reason: "invalid_scalar" } })
      );
    }
    expect(() => validateExactNumber("numeric", `0.${"0".repeat(128)}1`, "validation")).toThrow(
      expect.objectContaining({ details: { reason: "numeric_overflow" } })
    );
    expect(exactNumberText("numeric", 1e-7)).toBe("0.0000001");
    expect(exactNumberText("numeric", 1e21)).toBe("1000000000000000000000");
    expect(() => exactNumberText("integer", 1.5)).toThrow(expect.objectContaining({ code: "protocol_mismatch" }));
  });

  it("bumps revisions for real moves and allocates the positive head midpoint", () => {
    const { core, table, tableId } = setup();
    const create = () =>
      batchRows(core, tableId, { ops: [{ op: "create", row: {}, beforeRowId: null }] }, ctx(), true).result.rows[0]!;
    const first = create();
    const second = create();
    table.rows[0]!.orderKey = 10;
    table.rows[1]!.orderKey = 20;
    const receipt = batchRows(
      core,
      tableId,
      { ops: [{ op: "move", rowId: second.id, beforeRowId: first.id }] },
      ctx(),
      true
    );
    const moved = table.rows[1]!;
    expect(moved.orderKey).toBe(5);
    expect(moved.revision).not.toBe(second.revision);
    expect(receipt.revisions[second.id]).toBe(moved.revision);
    expect(table.envelopes.at(-1)?.events[0]).toMatchObject({
      type: "row.moved",
      payload: { row: { revision: moved.revision, orderKey: 5 } },
    });
    const head = table.headSeq;
    batchRows(core, tableId, { ops: [{ op: "move", rowId: second.id, beforeRowId: first.id }] }, ctx(), true);
    expect(table.headSeq).toBe(head);
  });

  it("hides tables from revoked board moves", async () => {
    const { core, tableId } = setup();
    const grants = { read: false, editData: false, saveCommonView: false, managePersonalViews: true };
    const move = buildMoveCard(core, grants);
    const input = {} as Parameters<typeof move>[1];
    await expect(move(tableId, input, ctx())).rejects.toMatchObject({ code: "not_found", message: "Table not found." });
    grants.read = true;
    await expect(move(tableId, input, ctx())).rejects.toMatchObject({ code: "forbidden" });
  });
});
