// @vitest-environment jsdom
// The write tails' session stand: the ambiguous paste redo's same-id
// replay (a lost response over the committed batch stands no duplicate
// create), and the dead session's late write receipts — the fatal death's
// drop (no revision seeding, no undo entry, no error overwrite) and the
// retry's revival's generation drop (the receipt captured before the death
// stands dropped over the fresh session too).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { act as reactAct } from "react";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, MutationContext, PageQuery, SubscriptionObserver } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { bridgeRowIds, ctx } from "./database-integrity.helpers";

afterEach(cleanup);

/** Seeds a fresh table over the given bridge (one text column + one row). */
async function seedTable(
  bridge: Pick<DatabaseBridge, "createTable" | "createColumn" | "batchRows">,
  name: string
): Promise<{ tableId: string; columnId: string; rowId: string }> {
  const table = await bridge.createTable({ name }, ctx());
  const column = await bridge.createColumn(
    table.result.id,
    { column: { name: "Value", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const receipt = await bridge.batchRows(
    table.result.id,
    { ops: [{ op: "create", row: { [column.result.id]: "seed" }, beforeRowId: null }] },
    ctx()
  );
  return { tableId: table.result.id, columnId: column.result.id, rowId: receipt.result.rows[0]!.id };
}

/** A gated promise (the late response's stand). */
function deferred(): { gate: Promise<void>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

/** Settles the async frames after the late tail. */
async function flush(): Promise<void> {
  await reactAct(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

/** The bridge with a gated `batchRows` + the captured stream observer (the
 *  late write's stand over the fatal death). */
async function gatedHarness(name: string, failWritesWith?: BridgeError) {
  const real = createMemoryDatabaseBridge();
  const seeded = await seedTable(real, name);
  const { gate, release } = deferred();
  let writeCalls = 0;
  let gateWrites = false;
  let observer: SubscriptionObserver | null = null;
  const wrapped: DatabaseBridge = {
    ...real,
    async batchRows(tableId: string, input: Parameters<DatabaseBridge["batchRows"]>[1], context: MutationContext) {
      if (gateWrites) {
        writeCalls += 1;
        await gate;
        // The armed failure stands the write's rejection AFTER the gate's
        // release (the late failure tail over the death).
        if (failWritesWith !== undefined) throw failWritesWith;
      }
      return real.batchRows(tableId, input, context);
    },
    subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
      observer = sub;
      return real.subscribeTable(tableId, input, sub);
    },
    snapshotTable: (tableId: string, query: PageQuery) => real.snapshotTable(tableId, query),
  } as unknown as DatabaseBridge;
  return {
    real,
    seeded,
    wrapped,
    release,
    get observer(): SubscriptionObserver {
      return observer!;
    },
    writeCalls: () => writeCalls,
    arm: () => {
      gateWrites = true;
    },
  };
}

describe("the ambiguous paste redo's replay (the committed batch's lost response)", () => {
  it("the redo replays under the same operation id (one created row, never a duplicate)", async () => {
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
        // The lost response: the paste's creates committed, the receipt never lands.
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
      const created = await result.current.pasteRows({
        updates: [],
        creates: [{ [seeded.columnId]: "pasted" }],
        beforeRowId: null,
      });
      expect(created).toHaveLength(1);
    });
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(2);
    await act(async () => {
      await result.current.undo();
    });
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(1);
    armLoss = true;
    // The first redo: the batch commits, the response is lost (the timeout).
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.errorCode).toBe("timeout");
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(2);
    // The retry of the SAME attempt replays under the same id: the bridge's
    // dedup stands the one created row, never a duplicate.
    await act(async () => {
      await result.current.redo();
    });
    expect(result.current.error).toBeNull();
    expect(contexts.at(-1)!.operationId).toBe(contexts[contexts.length - 2]!.operationId);
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(2);
    // The settled attempt ends with the redo: the undo removes the row.
    await act(async () => {
      await result.current.undo();
    });
    expect(await bridgeRowIds(base, seeded.tableId)).toHaveLength(1);
  });
});

describe("the dead session's late write receipts", () => {
  it("a late committed insert over the fatal death seeds no revision and no undo entry", async () => {
    const harness = await gatedHarness("People");
    const { result } = renderHook(() => useDatabaseTable(harness.wrapped, harness.seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    // The insert's commit stands late; the stream's fatal error stands the
    // death while the write is in flight.
    harness.arm();
    const pending = result.current.insertRow({ [harness.seeded.columnId]: "Late" });
    await waitFor(() => expect(harness.writeCalls()).toBe(1));
    reactAct(() => {
      harness.observer.error(new BridgeError("forbidden", "The access to the table was revoked."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The write's committed receipt lands after the death: the dead
    // session's tail stands dropped — no revision, no undo entry, and the
    // fatal error's display stands (the retry's stand).
    reactAct(() => {
      harness.release();
    });
    const insertedId = await pending;
    await flush();
    expect(result.current.phase).toBe("broken");
    expect(result.current.errorCode).toBe("forbidden");
    expect(result.current.rows).toEqual([]);
    expect(result.current.pendingRow).toBeNull();
    expect(result.current.canUndo).toBe(false);
    expect(result.current.revisionOf(insertedId)).toBeUndefined();
  });

  it("a late failed write over the death stands the fatal error's display (no overwrite)", async () => {
    const harness = await gatedHarness("People", new BridgeError("timeout", "The response was lost."));
    const { result } = renderHook(() => useDatabaseTable(harness.wrapped, harness.seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    harness.arm();
    const pending = result.current.updateRow(harness.seeded.rowId, { [harness.seeded.columnId]: "Late" });
    const rejection = pending.catch(() => undefined);
    await waitFor(() => expect(harness.writeCalls()).toBe(1));
    reactAct(() => {
      harness.observer.error(new BridgeError("not_found", "The table is gone."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The write's armed failure lands after the death: its note stands
    // dropped (the fatal code survives — the transient display would hide
    // it).
    reactAct(() => {
      harness.release();
    });
    await rejection;
    await flush();
    expect(result.current.phase).toBe("broken");
    expect(result.current.errorCode).toBe("not_found");
    expect(result.current.error).toBe("The table is gone.");
    expect(result.current.canUndo).toBe(false);
  });

  it("the dead session's late receipt stands dropped over the revived session (the generation's stand)", async () => {
    const harness = await gatedHarness("People");
    const { result } = renderHook(() => useDatabaseTable(harness.wrapped, harness.seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    harness.arm();
    const pending = result.current.insertRow({ [harness.seeded.columnId]: "Late" });
    await waitFor(() => expect(harness.writeCalls()).toBe(1));
    reactAct(() => {
      harness.observer.error(new BridgeError("not_found", "The table is gone."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The explicit retry revives the session (the fresh bootstrap over the
    // healthy bridge); the in-flight write is STILL pending.
    reactAct(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    // The dead session's receipt lands over the FRESH session: the captured
    // generation stands the drop — no undo entry, no revision over the
    // revived grid, no error overwrite.
    reactAct(() => {
      harness.release();
    });
    await pending;
    await flush();
    expect(result.current.phase).toBe("ready");
    expect(result.current.error).toBeNull();
    // The dead session's tail stands dropped over the fresh session: its
    // receipt pushes no undo entry (the live stream's own delivery may
    // still re-sync the committed row — the tail stands no entry / no
    // error / no refetch of its own).
    expect(result.current.canUndo).toBe(false);
    expect(await bridgeRowIds(harness.real, harness.seeded.tableId)).toHaveLength(2);
  });
});
