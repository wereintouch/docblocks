// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { BatchOp, DatabaseBridge, MutationContext, PageQuery } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

function context(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

describe("late row creation receipts", () => {
  it.each([false, true])("does not resurrect a row deleted before the receipt (invalidate=%s)", async (invalidate) => {
    const bridge = createMemoryDatabaseBridge();
    const table = await bridge.createTable({ name: "People" }, context());
    const column = await bridge.createColumn(
      table.result.id,
      { column: { name: "Name", type: "text", position: 0, nullable: true } },
      context()
    );
    let releaseReceipt: () => void = () => undefined;
    const receiptGate = new Promise<void>((resolve) => {
      releaseReceipt = resolve;
    });
    let createdId = "";
    let latestSnapshotSeq = 0;
    let writes = 0;
    const wrapped = {
      ...bridge,
      subscribeTable: (tableId, input, observer) =>
        bridge.subscribeTable(tableId, input, {
          ...observer,
          event: (event) => observer.event(invalidate ? { ...event, kind: "invalidate", events: [] } : event),
        }),
      batchRows: async (tableId: string, input: { ops: BatchOp[] }, ctx: MutationContext) => {
        writes++;
        const receipt = await bridge.batchRows(tableId, input, ctx);
        if (input.ops.some((op) => op.op === "create")) {
          createdId = receipt.result.rows[0]!.id;
          await receiptGate;
        }
        return receipt;
      },
      snapshotTable: async (tableId: string, query: PageQuery) => {
        const snapshot = await bridge.snapshotTable(tableId, query);
        latestSnapshotSeq = Math.max(latestSnapshotSeq, snapshot.page.asOfSeq);
        return snapshot;
      },
    } as DatabaseBridge;
    let current!: ReturnType<typeof useDatabaseTable>;
    function Grid() {
      current = useDatabaseTable(wrapped, table.result.id);
      return (
        <div>
          {[...current.rows, ...(current.pendingRow ? [current.pendingRow] : [])].map((row) => (
            <div key={row.rowId}>{String(row.cells[column.result.id])}</div>
          ))}
        </div>
      );
    }
    render(<Grid />);
    await waitFor(() => expect(current.phase).toBe("ready"));
    let insertion: Promise<string>;
    act(() => {
      insertion = current.insertRow({ [column.result.id]: "Late row" });
    });
    await waitFor(() => expect(createdId).not.toBe(""));
    await waitFor(() => expect(screen.getByText("Late row")).toBeTruthy());
    const deletion = await bridge.batchRows(table.result.id, { ops: [{ op: "delete", rowId: createdId }] }, context());
    await waitFor(() => {
      expect(latestSnapshotSeq).toBeGreaterThanOrEqual(deletion.committedSeq);
      expect(screen.queryByText("Late row")).toBeNull();
    });
    await act(async () => {
      releaseReceipt();
      await insertion;
    });
    expect(current.canUndo).toBe(false);
    expect(current.pendingRow).toBeNull();
    expect(current.revisionOf(createdId)).toBeUndefined();
    expect(screen.queryByText("Late row")).toBeNull();
    expect((await bridge.snapshotTable(table.result.id, {})).page.rows).toHaveLength(0);
    expect(writes).toBe(1);
  });

  it.each(["failure", "advance"])("keeps undo when post-commit verification has a %s", async (scenario) => {
    const bridge = createMemoryDatabaseBridge();
    const table = await bridge.createTable({ name: "People" }, context());
    const column = await bridge.createColumn(
      table.result.id,
      { column: { name: "Name", type: "text", position: 0, nullable: true } },
      context()
    );
    const tableId = table.result.id;
    const columnId = column.result.id;
    const seed = await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [columnId]: "Seed" } }] }, context());
    let releaseReceipt = () => {};
    let releaseScan = () => {};
    const receiptGate = new Promise<void>((resolve) => {
      releaseReceipt = resolve;
    });
    const scanGate = new Promise<void>((resolve) => {
      releaseScan = resolve;
    });
    let createdId = "";
    let snapshotSeq = 0;
    let scanning = false;
    let scans = 0;
    const wrapped: DatabaseBridge = {
      ...bridge,
      subscribeTable: (id, input, observer) =>
        bridge.subscribeTable(id, input, {
          ...observer,
          event: (event) => observer.event({ ...event, kind: "invalidate", events: [] }),
        }),
      batchRows: async (id, input, ctx) => {
        const receipt = await bridge.batchRows(id, input, ctx);
        if (input.ops.some((op) => op.op === "create")) {
          createdId = receipt.result.rows[0]!.id;
          await receiptGate;
        }
        return receipt;
      },
      snapshotTable: async (id, query) => {
        if (!query.filter) {
          scans++;
          scanning = true;
          await scanGate;
          if (scenario === "failure" || scans > 1) throw new Error("verification unavailable");
        }
        const snapshot = await bridge.snapshotTable(id, query);
        snapshotSeq = Math.max(snapshotSeq, snapshot.page.asOfSeq);
        return snapshot;
      },
    };
    const filter = { logic: "and" as const, conditions: [{ columnId, op: "is", value: "Visible" }] };
    const { result } = renderHook(() => useDatabaseTable(wrapped, tableId, filter));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    let insertion!: Promise<string>;
    act(() => {
      insertion = result.current.insertRow({ [columnId]: "Hidden" });
    });
    await waitFor(() => expect(createdId).not.toBe(""));
    const change = async (value: string) =>
      bridge.batchRows(
        tableId,
        { ops: [{ op: "update", rowId: seed.result.rows[0]!.id, cells: { [columnId]: value } }] },
        context()
      );
    const first = await change("First");
    await waitFor(() => expect(snapshotSeq).toBeGreaterThanOrEqual(first.committedSeq));
    act(() => {
      releaseReceipt();
    });
    await waitFor(() => expect(scanning).toBe(true));
    if (scenario === "advance") {
      const second = await change("Second");
      await waitFor(() => expect(snapshotSeq).toBeGreaterThanOrEqual(second.committedSeq));
    }
    await act(async () => {
      releaseScan();
      expect(await insertion).toBe(createdId);
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.pendingRow).toBeNull();
    await act(async () => {
      await result.current.undo();
    });
    expect((await bridge.snapshotTable(tableId, {})).page.rows.some((row) => row.id === createdId)).toBe(false);
  });

  it.each([false, true])(
    "keeps a filtered live row after a newer unrelated change (invalidate=%s)",
    async (invalidate) => {
      const bridge = createMemoryDatabaseBridge();
      const table = await bridge.createTable({ name: "People" }, context());
      const column = await bridge.createColumn(
        table.result.id,
        {
          column: { name: "Name", type: "text", position: 0, nullable: true },
        },
        context()
      );
      const tableId = table.result.id;
      const columnId = column.result.id;
      const seed = await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [columnId]: "Seed" } }] }, context());
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let createdId = "";
      let snapshotSeq = 0;
      let scans = 0;
      let nextPages = 0;
      const wrapped: DatabaseBridge = {
        ...bridge,
        subscribeTable: (id, input, observer) =>
          bridge.subscribeTable(id, input, {
            ...observer,
            event: (event) => observer.event(invalidate ? { ...event, kind: "invalidate", events: [] } : event),
          }),
        batchRows: async (id, input, ctx) => {
          const receipt = await bridge.batchRows(id, input, ctx);
          if (input.ops.some((op) => op.op === "create")) {
            createdId = receipt.result.rows[0]!.id;
            await gate;
          }
          return receipt;
        },
        snapshotTable: async (id, query) => {
          if (!query.filter) scans++;
          const snapshot = await bridge.snapshotTable(id, query.filter ? query : { ...query, limit: 1 });
          snapshotSeq = Math.max(snapshotSeq, snapshot.page.asOfSeq);
          return snapshot;
        },
        queryNextPage: async (id, input) => {
          nextPages++;
          return bridge.queryNextPage(id, input);
        },
      };
      const filter = { logic: "and" as const, conditions: [{ columnId, op: "is", value: "Visible" }] };
      const { result } = renderHook(() => useDatabaseTable(wrapped, tableId, filter));
      await waitFor(() => expect(result.current.phase).toBe("ready"));
      let insertion!: Promise<string>;
      act(() => {
        insertion = result.current.insertRow({ [columnId]: "Hidden" });
      });
      await waitFor(() => expect(createdId).not.toBe(""));
      const changed = await bridge.batchRows(
        tableId,
        { ops: [{ op: "update", rowId: seed.result.rows[0]!.id, cells: { [columnId]: "Other" } }] },
        context()
      );
      await waitFor(() => expect(snapshotSeq).toBeGreaterThanOrEqual(changed.committedSeq));
      await act(async () => {
        release();
        await insertion;
      });
      await waitFor(() => expect(result.current.pendingRow?.rowId).toBe(createdId));
      expect(result.current.canUndo).toBe(true);
      expect(scans).toBe(invalidate ? 1 : 0);
      expect(nextPages).toBe(invalidate ? 1 : 0);
    }
  );
});
