// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { SubscriptionObserver } from "../src/database/bridge";
import { useDatabaseTableSession } from "../src/database/use-database-table/use-database-table";
import { ctx, deferred, flush, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

it("does not expose board on classic sessions or without negotiated capability", async () => {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(base);
  const board = { snapshotBoard: vi.fn(), readLane: vi.fn(), moveCard: vi.fn() };
  const classic = { ...base, extensions: { ...base.extensions, board } };
  const classicSession = renderHook(() => useDatabaseTableSession(classic, tableId));
  await waitFor(() => expect(classicSession.result.current.data.phase).toBe("ready"));
  expect(classicSession.result.current.board).toBeUndefined();
  classicSession.unmount();
  const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const handle = await base.openProjection!(projection);
  const projected = { ...handle, extensions: { ...handle.extensions, board } };
  const session = renderHook(() => useDatabaseTableSession(projected, tableId, undefined, undefined, projection));
  await waitFor(() => expect(session.result.current.data.phase).toBe("ready"));
  expect(session.result.current.board).toBeUndefined();
});

it("coalesces a real event and its snapshot at the same head", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId, nameColumnId } = await seed(bridge);
  const gate = deferred();
  let delay = false;
  let event!: Parameters<SubscriptionObserver["event"]>[0];
  let observer!: SubscriptionObserver;
  const wrapped = {
    ...bridge,
    snapshotTable: async (...args: Parameters<typeof bridge.snapshotTable>) => {
      const snapshot = await bridge.snapshotTable(...args);
      if (delay) await gate.gate;
      return snapshot;
    },
    subscribeTable: (...args: Parameters<typeof bridge.subscribeTable>) => {
      observer = args[2];
      return bridge.subscribeTable(args[0], args[1], {
        ...observer,
        event: (next) => {
          event = next;
          observer.event(next);
        },
      });
    },
  };
  const { result } = renderHook(() => useDatabaseTableSession(wrapped, tableId));
  await waitFor(() => expect(result.current.data.phase).toBe("ready"));
  const initial = result.current.boardVersion;
  delay = true;
  await act(async () => {
    await bridge.batchRows(
      tableId,
      { ops: [{ op: "create", row: { [nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
  });
  await waitFor(() => expect(event).toBeDefined());
  expect(result.current.boardVersion).toBe(initial + 1);
  act(() => observer.event(event));
  expect(result.current.boardVersion).toBe(initial + 1);
  await act(async () => gate.release());
  await waitFor(() => expect(result.current.data.rows).toHaveLength(3));
  await flush();
  expect(result.current.boardVersion).toBe(initial + 1);
});

it("coalesces a local snapshot followed by the same event", async () => {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId, nameColumnId } = await seed(bridge);
  let event!: Parameters<SubscriptionObserver["event"]>[0];
  let observer!: SubscriptionObserver;
  const wrapped = {
    ...bridge,
    subscribeTable: (...args: Parameters<typeof bridge.subscribeTable>) => {
      observer = args[2];
      return bridge.subscribeTable(args[0], args[1], {
        ...observer,
        event: (next) => {
          event = next;
        },
      });
    },
  };
  const { result } = renderHook(() => useDatabaseTableSession(wrapped, tableId));
  await waitFor(() => expect(result.current.data.phase).toBe("ready"));
  const initial = result.current.boardVersion;
  await act(async () => {
    await result.current.data.insertRow({ [nameColumnId]: "Carol" });
  });
  await waitFor(() => expect(result.current.data.rows).toHaveLength(3));
  await waitFor(() => expect(event).toBeDefined());
  expect(result.current.boardVersion).toBe(initial + 1);
  act(() => observer.event(event));
  await flush();
  expect(result.current.boardVersion).toBe(initial + 1);
  await act(async () => {
    await result.current.data.insertRow({ [nameColumnId]: "Dave" });
  });
  await waitFor(() => expect(result.current.data.rows).toHaveLength(4));
  expect(result.current.boardVersion).toBe(initial + 2);
});

it("exposes scoped board reads to viewers, tracks table heads and revokes the session", async () => {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(base);
  const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const handle = await base.openProjection!(projection);
  const board = { snapshotBoard: vi.fn().mockResolvedValue({ lanes: [] }), readLane: vi.fn(), moveCard: vi.fn() };
  const protocol = {
    ...(await handle.describeProtocol()),
    capabilities: [...(await handle.describeProtocol()).capabilities, "kanbanV1" as const],
  };
  let observer!: SubscriptionObserver;
  let seq = 0;
  const unsubscribe = vi.fn();
  const bridge = {
    ...handle,
    extensions: { ...handle.extensions, board },
    describeProtocol: async () => protocol,
    subscribeTable: vi.fn((_id, input, next) => {
      observer = next;
      seq = input.afterSeq;
      return { unsubscribe };
    }),
  };
  const { result } = renderHook(() =>
    useDatabaseTableSession(bridge, tableId, undefined, undefined, projection, false)
  );
  await waitFor(() => expect(observer).toBeDefined());
  expect(result.current.board).toBeUndefined();
  act(() => observer.ready({ afterSeq: seq, headSeq: seq, protocol }));
  await waitFor(() => expect(result.current.board).toBeDefined());
  await result.current.board!.snapshotBoard(tableId, { groupColumnId: "status" });
  expect(board.snapshotBoard).toHaveBeenCalledOnce();
  const initial = result.current.boardVersion;
  const view = result.current.viewVersion;
  act(() =>
    observer.event({
      tableId,
      seq: seq + 1,
      prevSeq: seq || null,
      txId: "tx",
      kind: "commit",
      originSessionId: "session",
      operationId: "operation",
      receipt: { operationId: "operation", txId: "tx", committedSeq: seq + 1, result: null, revisions: {} },
      events: [],
    })
  );
  expect(result.current.boardVersion).toBeGreaterThan(initial);
  expect(result.current.viewVersion).toBe(view);
  const version = result.current.boardVersion;
  act(() => {
    observer.status("connecting");
    observer.ready({ afterSeq: seq, headSeq: seq, protocol });
  });
  expect(result.current.boardVersion).toBe(version + 1);
  const beforeGap = result.current.boardVersion;
  act(() =>
    observer.event({
      tableId,
      seq: seq + 3,
      prevSeq: seq + 2,
      txId: "gap",
      kind: "invalidate",
      originSessionId: null,
      operationId: null,
      receipt: null,
      events: [],
    })
  );
  await waitFor(() => expect(bridge.subscribeTable).toHaveBeenCalledTimes(2));
  act(() => observer.ready({ afterSeq: seq, headSeq: seq, protocol }));
  await waitFor(() => expect(result.current.boardVersion).toBe(beforeGap + 1));
  const scoped = result.current.board!;
  act(() => result.current.revokeBoard());
  await waitFor(() => expect(result.current.data.phase).toBe("broken"));
  expect(result.current.data.errorCode).toBe("forbidden");
  expect(result.current.data.table).toBeNull();
  expect(result.current.data.capabilities).toEqual([]);
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  await expect(scoped.snapshotBoard(tableId, { groupColumnId: "status" })).rejects.toMatchObject({
    code: "protocol_mismatch",
  });
});
