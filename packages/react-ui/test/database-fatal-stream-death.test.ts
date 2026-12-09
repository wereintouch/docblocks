// @vitest-environment jsdom
// The fatal table death's invalidation: the late success of a pending read
// (the event refetch, the loadMore page, the write tail's refresh) and the
// stale subscription's deliveries stand dropped over the death — the
// cleared cache stands cleared (the broken phase, the empty rows, the null
// cursor, no revision) until the explicit retry.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { act } from "react";

import type {
  DatabaseBridge,
  MutationContext,
  PageQuery,
  SubscriptionObserver,
  TableEvent,
} from "../src/database/bridge";
import { BridgeError } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

function ctx(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

/** Seeds the table (the Name column + two rows). */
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
  return { tableId: table.result.id, nameColumnId: column.result.id, rowIds };
}

/** A gated promise (the late response's stand). */
function deferred(): { gate: Promise<void>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

/** The stream's invalidate envelope (chained to the given head). */
function invalidateOf(tableId: string, seq: number, prevSeq: number): TableEvent {
  return {
    tableId,
    seq,
    prevSeq,
    txId: "tx-invalidate",
    kind: "invalidate",
    originSessionId: null,
    operationId: null,
    receipt: null,
    events: [],
  };
}

/** Settles the async frames after the late delivery. */
async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("the fatal table death — the pending reads' + the stale deliveries' stands", () => {
  it("the late refetch's success after a fatal stream error stands dropped (no cache resurrection)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    let snapshotCalls = 0;
    let headSeq = 0;
    let observer: SubscriptionObserver | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        snapshotCalls += 1;
        // The event's refetch stands late (the legitimately read snapshot's
        // delayed delivery over the death).
        if (snapshotCalls === 2) await gate;
        return real.snapshotTable(tableId, query);
      },
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        observer = sub;
        return real.subscribeTable(tableId, input, {
          ...sub,
          ready: (value) => {
            headSeq = value.headSeq;
            sub.ready(value);
          },
        });
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(2);
    // The event stands the refetch (gated late), then the stream's fatal
    // error stands the death over the pending refetch.
    act(() => {
      observer!.event(invalidateOf(seeded.tableId, headSeq + 1, headSeq));
    });
    await waitFor(() => expect(snapshotCalls).toBe(2));
    act(() => {
      observer!.error(new BridgeError("forbidden", "The access to the table was revoked."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The late snapshot's success arrives AFTER the death: the token's
    // supersession stands the drop — no rows / revisions / cursor over the
    // dead session.
    release();
    await flush();
    expect(result.current.phase).toBe("broken");
    expect(result.current.errorCode).toBe("forbidden");
    expect(result.current.rows).toEqual([]);
    expect(result.current.nextCursor).toBeNull();
    expect(result.current.revisionOf(seeded.rowIds[0]!)).toBeUndefined();
  });

  it("the explicit retry after the death revives the session (the retry stands alive)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    let observer: SubscriptionObserver | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        observer = sub;
        return real.subscribeTable(tableId, input, sub);
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    act(() => {
      observer!.error(new BridgeError("not_found", "The table is gone."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    expect(result.current.rows).toEqual([]);
    // The retry stands the fresh session: the table's live state stands
    // reloaded (the death's stand is not a permanent lockout).
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.nextCursor).toBeNull();
  });

  it("the late loadMore page after a fatal death stands dropped (no appended rows)", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    let pageCalls = 0;
    let observer: SubscriptionObserver | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      // The page size stands small (the cursor's stand over the two rows).
      snapshotTable: (tableId: string, query: PageQuery) => real.snapshotTable(tableId, { ...query, limit: 1 }),
      queryNextPage: async (tableId: string, input: Parameters<DatabaseBridge["queryNextPage"]>[1]) => {
        pageCalls += 1;
        await gate;
        return real.queryNextPage(tableId, input);
      },
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        observer = sub;
        return real.subscribeTable(tableId, input, sub);
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.nextCursor).not.toBeNull();
    // The continuation stands in flight, then the fatal error stands the
    // death; the page's late success arrives after it.
    void result.current.loadMore();
    await waitFor(() => expect(pageCalls).toBe(1));
    act(() => {
      observer!.error(new BridgeError("not_found", "The table is gone."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    release();
    await flush();
    expect(result.current.phase).toBe("broken");
    expect(result.current.rows).toEqual([]);
    expect(result.current.nextCursor).toBeNull();
  });

  it("the late write tail's refresh after a fatal death stands no resurrection", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    const { gate, release } = deferred();
    let writeCalls = 0;
    let gateWrites = false;
    let observer: SubscriptionObserver | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      batchRows: async (
        tableId: string,
        input: Parameters<DatabaseBridge["batchRows"]>[1],
        context: MutationContext
      ) => {
        if (gateWrites) {
          writeCalls += 1;
          await gate;
        }
        return real.batchRows(tableId, input, context);
      },
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        observer = sub;
        return real.subscribeTable(tableId, input, sub);
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    // The insert's commit stands late; the stream's fatal error stands the
    // death while the write is in flight.
    gateWrites = true;
    void result.current.insertRow({ [seeded.nameColumnId]: "Zed" });
    await waitFor(() => expect(writeCalls).toBe(1));
    act(() => {
      observer!.error(new BridgeError("forbidden", "The access to the table was revoked."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The write's completion tail stands its refresh — the dead session's
    // refetch stands no load: the cleared cache stands cleared.
    release();
    await flush();
    expect(result.current.phase).toBe("broken");
    expect(result.current.errorCode).toBe("forbidden");
    expect(result.current.rows).toEqual([]);
    expect(result.current.pendingRow).toBeNull();
  });

  it("the stale subscription's deliveries after the death stand no restart", async () => {
    const real = createMemoryDatabaseBridge();
    const seeded = await seed(real);
    let subscriptions = 0;
    let headSeq = 0;
    let observer: SubscriptionObserver | null = null;
    const wrapped: DatabaseBridge = {
      ...real,
      subscribeTable: (tableId: string, input: { afterSeq: number }, sub: SubscriptionObserver) => {
        subscriptions += 1;
        observer = sub;
        return real.subscribeTable(tableId, input, {
          ...sub,
          ready: (value) => {
            headSeq = value.headSeq;
            sub.ready(value);
          },
        });
      },
    } as unknown as DatabaseBridge;
    const { result } = renderHook(() => useDatabaseTable(wrapped, seeded.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    act(() => {
      observer!.error(new BridgeError("forbidden", "The access to the table was revoked."));
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    // The dead subscription's queued deliveries (the forced rebaseline's
    // reset, a chained event): the generation's staleness stands the drop —
    // no fresh bootstrap over the death.
    act(() => {
      observer!.reset({ code: "replay_expired" });
      observer!.event(invalidateOf(seeded.tableId, headSeq + 1, headSeq));
    });
    await flush();
    expect(subscriptions).toBe(1);
    expect(result.current.phase).toBe("broken");
    expect(result.current.rows).toEqual([]);
  });
});
