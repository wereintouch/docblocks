// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, MutationContext, PageQuery, SubscriptionObserver } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";

const context = (): MutationContext => ({ operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() });

async function setup(failRefresh: boolean) {
  const real = createMemoryDatabaseBridge();
  const table = await real.createTable({ name: "People" }, context());
  const column = await real.createColumn(
    table.result.id,
    {
      column: { name: "Name", type: "text", position: 0, nullable: true },
    },
    context()
  );
  for (const name of ["Alice", "Bob"]) {
    await real.batchRows(
      table.result.id,
      { ops: [{ op: "create", row: { [column.result.id]: name }, beforeRowId: null }] },
      context()
    );
  }
  let calls = 0;
  let closed = 0;
  let observer: SubscriptionObserver | undefined;
  let failing = true;
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async (id: string, query: PageQuery) => {
      calls++;
      if (failRefresh && calls > 1 && failing) throw new BridgeError("not_found", "Table removed");
      return real.snapshotTable(id, { ...query, limit: 1 });
    },
    queryNextPage: async () => {
      throw new BridgeError(failRefresh ? "cursor_expired" : "forbidden", "Read failed");
    },
    subscribeTable: (id, input, sub) => {
      observer = sub;
      const handle = real.subscribeTable(id, input, sub);
      return {
        unsubscribe: () => {
          closed++;
          handle.unsubscribe();
        },
      };
    },
  };
  return {
    bridge,
    tableId: table.result.id,
    getClosed: () => closed,
    getObserver: () => observer,
    recover: () => {
      failing = false;
    },
  };
}

describe("table page read failures", () => {
  it("preserves undo history when an expired cursor triggers a new baseline", async () => {
    const fixture = await setup(false);
    const bridge: DatabaseBridge = {
      ...fixture.bridge,
      subscribeTable: () => ({ unsubscribe: () => undefined }),
      queryNextPage: async () => {
        throw new BridgeError("cursor_expired", "Expired");
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, fixture.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(async () => {
      await result.current.insertRow();
    });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    await act(async () => {
      await result.current.loadMore();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.canUndo).toBe(true);
  });

  it("keeps pending mutation tails alive across cursor recovery", async () => {
    const fixture = await setup(false);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const bridge: DatabaseBridge = {
      ...fixture.bridge,
      subscribeTable: () => ({ unsubscribe: () => undefined }),
      queryNextPage: async () => {
        throw new BridgeError("cursor_expired", "Expired");
      },
      batchRows: async (...args) => {
        const receipt = await fixture.bridge.batchRows(...args);
        await gate;
        return receipt;
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, fixture.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    let pending!: Promise<string | null>;
    act(() => {
      pending = result.current.insertRow();
    });
    await act(async () => {
      await result.current.loadMore();
    });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(async () => {
      release();
      await pending;
    });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
  });

  it("clears a mutation refresh failure after a successful stream snapshot", async () => {
    const fixture = await setup(false);
    let observer!: SubscriptionObserver;
    let baseline = 0;
    let calls = 0;
    const bridge: DatabaseBridge = {
      ...fixture.bridge,
      subscribeTable: (_id, input, sub) => {
        baseline = input.afterSeq;
        observer = sub;
        return { unsubscribe: () => undefined };
      },
      snapshotTable: async (id, query) => {
        calls++;
        if (calls === 2) throw new BridgeError("unavailable", "Read failed");
        return fixture.bridge.snapshotTable(id, query);
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, fixture.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(async () => {
      await result.current.insertRow();
    });
    await waitFor(() => expect(result.current.errorCode).toBe("unavailable"));
    act(() =>
      observer.event({
        tableId: fixture.tableId,
        seq: baseline + 1,
        prevSeq: baseline,
        txId: "tx",
        kind: "invalidate",
        originSessionId: null,
        operationId: null,
        receipt: null,
        events: [],
      })
    );
    await waitFor(() => expect(result.current.errorCode).toBeNull());
  });
  it("drops a late page after a fatal page failure", async () => {
    const fixture = await setup(false);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const bridge: DatabaseBridge = {
      ...fixture.bridge,
      queryNextPage: async (id, input) => {
        calls++;
        if (calls === 1) {
          const snapshot = await fixture.bridge.snapshotTable(id, {});
          await gate;
          return {
            ...snapshot.page,
            rows: [{ id: "late", cells: {}, revision: "1", orderKey: 0 }],
            nextCursor: null,
            asOfSeq: input.asOfSeq,
            queryFingerprint: input.queryFingerprint,
          };
        }
        throw new BridgeError("forbidden", "Read failed");
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, fixture.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.loadMore();
    });
    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.phase).toBe("broken");
    expect(result.current.rows).toEqual([]);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.revisionOf("late")).toBeUndefined();
  });

  it.each(["forbidden", "unavailable"] as const)(
    "reports a %s refresh failure and retries by reading",
    async (code) => {
      const fixture = await setup(false);
      let snapshots = 0;
      let writes = 0;
      let failing = true;
      const bridge: DatabaseBridge = {
        ...fixture.bridge,
        subscribeTable: () => ({ unsubscribe: () => undefined }),
        snapshotTable: async (id, query) => {
          snapshots++;
          if (snapshots > 1 && failing) throw new BridgeError(code, "Refresh failed");
          return fixture.bridge.snapshotTable(id, query);
        },
        batchRows: async (...args) => {
          writes++;
          return fixture.bridge.batchRows(...args);
        },
      };
      const { result } = renderHook(() => useDatabaseTable(bridge, fixture.tableId));
      await waitFor(() => expect(result.current.phase).toBe("ready"));
      await act(async () => {
        await result.current.insertRow();
      });
      await waitFor(() => expect(result.current.errorCode).toBe(code));
      if (code === "forbidden") {
        expect(result.current.phase).toBe("broken");
        expect(result.current.rows).toEqual([]);
      } else expect(result.current.phase).toBe("ready");
      failing = false;
      act(() => result.current.retry());
      await waitFor(() => expect(result.current.phase).toBe("ready"));
      await waitFor(() => expect(result.current.errorCode).toBeNull());
      expect(writes).toBe(1);
      expect(snapshots).toBeGreaterThan(2);
    }
  );

  it.each([false, true])("fatal read clears and stops the session (refresh=%s)", async (failRefresh) => {
    const fixture = await setup(failRefresh);
    const { result } = renderHook(() => useDatabaseTable(fixture.bridge, fixture.tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const id = result.current.rows[0]!.rowId;
    expect(result.current.nextCursor).not.toBeNull();
    const stale = fixture.getObserver()!;
    await act(async () => {
      await result.current.loadMore();
    });
    await waitFor(() => expect(result.current.phase).toBe("broken"));
    expect(result.current.errorCode).toBe(failRefresh ? "not_found" : "forbidden");
    expect(result.current.rows).toEqual([]);
    expect(result.current.nextCursor).toBeNull();
    expect(result.current.revisionOf(id)).toBeUndefined();
    expect(fixture.getClosed()).toBeGreaterThan(0);
    act(() => stale.reset({ code: "gap_detected" }));
    expect(result.current.phase).toBe("broken");
    fixture.recover();
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.rows).toHaveLength(1);
  });
});
