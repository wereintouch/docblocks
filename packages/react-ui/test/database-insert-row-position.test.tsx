// @vitest-environment jsdom
// The row insert's positional seat: `insertRow(cells, { beforeRowId })`
// seats the new row before the given row id (the Shift+Enter's stand).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { act } from "react";

import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

function ctx(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

async function seed(bridge: ReturnType<typeof createMemoryDatabaseBridge>) {
  const table = await bridge.createTable({ name: "People" }, ctx());
  const column = await bridge.createColumn(
    table.result.id,
    { column: { name: "Name", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const rowIds: string[] = [];
  for (const name of ["Alice", "Bob"]) {
    const receipt = await bridge.batchRows(
      table.result.id,
      { ops: [{ op: "create", row: { [column.result.id]: name }, beforeRowId: null }] },
      ctx()
    );
    rowIds.push(receipt.result.rows[0]!.id);
  }
  return { tableId: table.result.id, rowIds };
}

describe("the row insert's positional seat", () => {
  it("inserts a row before the given seat", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    const { result } = renderHook(() => useDatabaseTable(bridge as DatabaseBridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const [first, second] = result.current.rows;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    const newId = await act(() => result.current.insertRow({}, { beforeRowId: second!.rowId }));
    await waitFor(() => expect(result.current.rows.length).toBe(3));
    expect(result.current.rows.map((row) => row.rowId)).toEqual([first!.rowId, newId, second!.rowId]);
  });
});
