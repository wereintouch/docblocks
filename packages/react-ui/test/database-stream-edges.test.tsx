// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import type { DatabaseBridge, SubscriptionObserver } from "../src/database/bridge";
import { BridgeError } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { bootstrapSnapshotOf } from "../src/database/use-database-table/bootstrap-snapshot";
import { ctx, deferred, seed, wrapMemoryBridge } from "./database-stream-recovery.helpers";

it("retains a subsequent write failure with the same message after a successful refetch", async () => {
  const real = createMemoryDatabaseBridge();
  const seeded = await seed(real);
  let calls = 0;
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async (...args) => {
      if (++calls === 2) throw new BridgeError("transient", "Same failure");
      return real.snapshotTable(...args);
    },
    batchRows: async () => {
      throw new BridgeError("conflict", "Same failure");
    },
  };
  const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  await real.batchRows(seeded.tableId, { ops: [{ op: "delete", rowId: seeded.rowIds[0]! }] }, ctx());
  await waitFor(() => expect(result.current.errorCode).toBe("transient"));
  await act(async () => {
    await result.current.updateRow(seeded.rowIds[1]!, { [seeded.nameColumnId]: "X" }).catch(() => undefined);
  });
  expect(result.current.errorCode).toBe("conflict");
  await real.batchRows(seeded.tableId, { ops: [{ op: "delete", rowId: seeded.rowIds[1]! }] }, ctx());
  await waitFor(() => expect(calls).toBeGreaterThanOrEqual(3));
  expect(result.current.errorCode).toBe("conflict");
});

it("does not publish a stale schema after a superseded bootstrap", async () => {
  const real = createMemoryDatabaseBridge();
  const seeded = await seed(real);
  const { gate, release } = deferred();
  let current = true;
  let descriptions = 0;
  let snapshots = 0;
  const descriptionRef = { current: null };
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async () => {
      snapshots++;
      throw new BridgeError("invalid_filter", "invalid");
    },
    describeTable: async (id) => {
      descriptions++;
      await gate;
      return real.describeTable(id);
    },
  };
  const pending = bootstrapSnapshotOf({
    bridge,
    tableId: seeded.tableId,
    filter: { logic: "and", conditions: [] },
    wireQuery: () => ({}),
    currentView: () => ({}),
    descriptionRef,
    setNormalizedView: () => {
      throw new Error("stale view published");
    },
    isCurrent: () => current,
  }).catch(() => undefined);
  await waitFor(() => expect(descriptions).toBe(1));
  current = false;
  release();
  await pending;
  expect(descriptionRef.current).toBeNull();
  expect(snapshots).toBe(1);
});

it("discards undo history on reset", async () => {
  const real = createMemoryDatabaseBridge();
  const seeded = await seed(real);
  const { gate, release } = deferred();
  const wrapped = wrapMemoryBridge(real, async (call) => {
    if (call >= 3) await gate;
  });
  let observer: SubscriptionObserver;
  const bridge: DatabaseBridge = {
    ...wrapped.bridge,
    subscribeTable: (id, input, sub) => {
      observer = sub;
      return wrapped.bridge.subscribeTable(id, input, sub);
    },
  };
  const { result } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  await act(async () => {
    await result.current.updateRow(seeded.rowIds[0]!, { [seeded.nameColumnId]: "Edited" });
  });
  await waitFor(() => expect(result.current.canUndo).toBe(true));
  act(() => observer.reset({ code: "permission_lost" }));
  expect(result.current.canUndo).toBe(false);
  expect(result.current.rows).toEqual([]);
  release();
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  expect(result.current.canUndo).toBe(false);
});

it("unsubscribes a synchronously reset subscription and clears its prior error", async () => {
  const real = createMemoryDatabaseBridge();
  const seeded = await seed(real);
  const { gate, release } = deferred();
  let calls = 0;
  let unsubs = 0;
  const bridge: DatabaseBridge = {
    ...real,
    snapshotTable: async (...args) => {
      if (++calls === 2) await gate;
      return real.snapshotTable(...args);
    },
    subscribeTable: (_id, _input, sub) => {
      if (calls === 1) {
        sub.error(new BridgeError("transient", "private error"));
        sub.reset({ code: "permission_lost" });
      }
      return {
        unsubscribe: () => {
          unsubs++;
        },
      };
    },
  };
  const { result, unmount } = renderHook(() => useDatabaseTable(bridge, seeded.tableId));
  await waitFor(() => expect(calls).toBe(2));
  expect(result.current.phase).toBe("loading");
  expect(result.current.error).toBeNull();
  expect(result.current.table).toBeNull();
  expect(unsubs).toBe(1);
  release();
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  unmount();
  expect(unsubs).toBe(2);
});
