// @vitest-environment jsdom
// The write paths' guards over the bridge: the conflict retry's local
// schema read (a relink must not inherit the late description), the `cas`
// capability's gate over the explicit pin and the column patch, and the
// ambiguous redo's same-id replay (a lost create response stands no
// duplicate over the retry).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { BatchOp, DatabaseBridge, Id, MutationContext, TableDescription } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { bridgeRowIds, ctx } from "./database-integrity.helpers";

afterEach(cleanup);

/** The baseline bridge without the `cas` capability: the wire must carry
 *  no `expectedRevision` — the LWW default stands. */
function withoutCas(bridge: DatabaseBridge): DatabaseBridge {
  return {
    ...bridge,
    async describeProtocol() {
      const descriptor = await bridge.describeProtocol();
      return {
        ...descriptor,
        capabilities: descriptor.capabilities.filter((capability) => capability !== "cas"),
      };
    },
  };
}

/** Seeds a fresh table with one text column (the rows stand added after). */
async function seedTable(bridge: DatabaseBridge, name: string): Promise<{ tableId: string; columnId: string }> {
  const table = await bridge.createTable({ name }, ctx());
  const column = await bridge.createColumn(
    table.result.id,
    { column: { name: "Value", type: "text", position: 0, nullable: true } },
    ctx()
  );
  return { tableId: table.result.id, columnId: column.result.id };
}

/** The table's first row (a single cell over the given column). */
async function seedRow(bridge: DatabaseBridge, tableId: string, columnId: string, value: string): Promise<string> {
  const receipt = await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [columnId]: value }, beforeRowId: null }] },
    ctx()
  );
  return receipt.result.rows[0]!.id;
}

describe("the conflict retry's schema read (the relink's stand)", () => {
  it("a late conflict's describe does not stand over the relinked table's schema", async () => {
    const base = createMemoryDatabaseBridge();
    const first = await seedTable(base, "First");
    const second = await seedTable(base, "Second");
    // The gate: the conflict's describeTable(First) parks until the release
    // — the relink to Second completes inside the window.
    let armed = false;
    let conflictLanded = false;
    let release!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const describeParked = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const bridge: DatabaseBridge = {
      ...base,
      async updateColumn(tableId, columnId, patch, context) {
        if (tableId === first.tableId && !conflictLanded) {
          conflictLanded = true;
          armed = true;
          throw new BridgeError("conflict", "The column changed.");
        }
        return base.updateColumn(tableId, columnId, patch, context);
      },
      async describeTable(tableId: Id): Promise<TableDescription> {
        const description = await base.describeTable(tableId);
        if (armed && tableId === first.tableId) {
          entered();
          await gate;
        }
        return description;
      },
    };
    const { result, rerender } = renderHook(({ table }) => useDatabaseTable(bridge, table), {
      initialProps: { table: first.tableId },
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const rename = result.current.renameColumn(first.columnId, "Mine");
    await describeParked; // the conflict's retry stands parked over the describe
    rerender({ table: second.tableId });
    await waitFor(() => expect(result.current.table?.name).toBe("Second"));
    await act(async () => {
      release();
      await rename;
    });
    // The current table's schema stands intact (the late read stayed local
    // to the operation), and the previous table's op stands no undo entry.
    expect(result.current.table?.name).toBe("Second");
    expect(result.current.canUndo).toBe(false);
    expect(result.current.error).toBeNull();
    // The retry itself stayed addressed to the previous table: the rename
    // landed there.
    const afterFirst = await base.describeTable(first.tableId);
    expect(afterFirst.columns.find((column) => column.id === first.columnId)?.name).toBe("Mine");
    // The subsequent rename over the CURRENT table reaches the bridge (the
    // poisoned description would hide its column and stand a silent no-op).
    await act(async () => {
      await result.current.renameColumn(second.columnId, "B renamed");
    });
    const afterSecond = await base.describeTable(second.tableId);
    expect(afterSecond.columns.find((column) => column.id === second.columnId)?.name).toBe("B renamed");
  });
});

describe("the `cas` capability's gate over the write's mutation", () => {
  it("the pinned draft's write stands the LWW default without the capability", async () => {
    const base = createMemoryDatabaseBridge();
    const seeded = await seedTable(base, "People");
    const rowId = await seedRow(base, seeded.tableId, seeded.columnId, "A");
    const calls: BatchOp[][] = [];
    const bridge: DatabaseBridge = {
      ...withoutCas(base),
      batchRows(tableId, input, context) {
        calls.push(input.ops);
        return base.batchRows(tableId, input, context);
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.capabilities).not.toContain("cas");
    // The draft session's open stand: the known revision (the CAS would
    // stand it — the capability's absence must strip it from the wire).
    const openRevision = result.current.revisionOf(rowId);
    expect(openRevision).toBeDefined();
    // The peer's commit mid-session (the pin goes stale): with the
    // capability off the close stands LWW — no expectedRevision on the
    // wire, the write commits (the strict adapter would reject it).
    await act(async () => {
      await base.batchRows(
        seeded.tableId,
        { ops: [{ op: "update", rowId, cells: { [seeded.columnId]: "peer" } }] },
        ctx()
      );
    });
    await waitFor(() => expect(result.current.rows[0]!.cells[seeded.columnId]).toBe("peer"));
    await act(async () => {
      await result.current.updateRow(rowId, { [seeded.columnId]: "local" }, openRevision);
    });
    expect(calls.at(-1)![0]).not.toHaveProperty("expectedRevision");
    await waitFor(() => expect(result.current.rows[0]!.cells[seeded.columnId]).toBe("local"));
  });

  it.each([{ cas: false }, { cas: true }])(
    "the column patch carries expectedRevision only with the capability (cas: $cas)",
    async ({ cas }) => {
      const base = cas ? createMemoryDatabaseBridge() : withoutCas(createMemoryDatabaseBridge());
      const seeded = await seedTable(base, "Tasks");
      const contexts: MutationContext[] = [];
      const bridge: DatabaseBridge = {
        ...base,
        updateColumn(tableId, columnId, patch, context) {
          contexts.push(context);
          return base.updateColumn(tableId, columnId, patch, context);
        },
      };
      const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
      await waitFor(() => expect(result.current.phase).toBe("ready"));
      await act(async () => {
        await result.current.renameColumn(seeded.columnId, "Renamed");
      });
      expect(contexts).toHaveLength(1);
      if (cas) expect(contexts[0]).toHaveProperty("expectedRevision");
      else expect(contexts[0]).not.toHaveProperty("expectedRevision");
      const after = await base.describeTable(seeded.tableId);
      expect(after.columns[0]?.name).toBe("Renamed");
    }
  );
});

describe("the ambiguous redo's replay (the lost response's stand)", () => {
  it("the redo of an ambiguous row create replays under the same operation id (one row)", async () => {
    const base = createMemoryDatabaseBridge();
    const seeded = await seedTable(base, "Tasks");
    const contexts: MutationContext[] = [];
    let armLoss = false;
    let lost = false;
    const bridge: DatabaseBridge = {
      ...base,
      async batchRows(tableId, input, context) {
        contexts.push(context);
        const receipt = await base.batchRows(tableId, input, context);
        // The lost response: the create committed, the receipt never lands.
        if (armLoss && !lost && input.ops.some((op) => op.op === "create")) {
          lost = true;
          throw new BridgeError("timeout", "The response was lost.");
        }
        return receipt;
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(async () => {
      await result.current.insertRow({ [seeded.columnId]: "new" });
    });
    await act(async () => {
      await result.current.undo();
    });
    expect(await bridgeRowIds(base, seeded.tableId)).toEqual([]);
    armLoss = true;
    // The first redo: the commit lands, the response is lost (the timeout).
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.errorCode).toBe("timeout");
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(1);
    // The retry of the SAME attempt replays under the same id: the bridge's
    // dedup stands one row, never a duplicate.
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.error).toBeNull();
    expect(contexts.at(-1)!.operationId).toBe(contexts[contexts.length - 2]!.operationId);
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(1);
    // The next cycle stands a FRESH id (the retry's stand ends with the
    // settled attempt); the undo removes the single row.
    await act(async () => {
      await result.current.undo();
    });
    expect(await bridgeRowIds(base, seeded.tableId)).toEqual([]);
    await act(async () => {
      await result.current.redo();
    });
    expect(contexts.at(-1)!.operationId).not.toBe(contexts[2]!.operationId);
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(1);
  });

  it("the redo of an ambiguous column create replays under the same operation id (one column)", async () => {
    const base = createMemoryDatabaseBridge();
    const seeded = await seedTable(base, "Tasks");
    const contexts: MutationContext[] = [];
    let armLoss = false;
    let lost = false;
    const bridge: DatabaseBridge = {
      ...base,
      async createColumn(tableId, input, context) {
        contexts.push(context);
        const receipt = await base.createColumn(tableId, input, context);
        // The lost response: the create committed, the receipt never lands.
        if (armLoss && !lost && input.column.name === "Added") {
          lost = true;
          throw new BridgeError("timeout", "The response was lost.");
        }
        return receipt;
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const columnIds = async (): Promise<string[]> =>
      (await base.describeTable(seeded.tableId)).columns.map((column) => column.id);
    await act(async () => {
      await result.current.addColumn({ id: "draft", name: "Added", type: "text" });
    });
    await act(async () => {
      await result.current.undo();
    });
    expect(await columnIds()).toEqual([seeded.columnId]);
    armLoss = true;
    // The first redo: the commit lands, the response is lost.
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.errorCode).toBe("timeout");
    expect(await columnIds()).toHaveLength(2);
    // The retry replays under the same id: the bridge's dedup stands one
    // column, never a duplicate.
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.error).toBeNull();
    expect(contexts.at(-1)!.operationId).toBe(contexts[contexts.length - 2]!.operationId);
    expect(await columnIds()).toHaveLength(2);
  });
});
