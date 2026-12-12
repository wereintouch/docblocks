// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { SubscriptionObserver } from "../src/database/bridge";
import { useDatabaseTableSession } from "../src/database/use-database-table/use-database-table";
import { ctx, seed } from "./database-stream-recovery.helpers";

it("does not refresh the list for a missed public change until the replacement stream is ready", async () => {
  const base = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seed(base);
  const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const handle = await base.openProjection!(projection);
  const protocol = await handle.describeProtocol();
  let accept: (() => void) | undefined;
  handle.subscribeTable = (_id, input, next) => {
    accept = () => next.ready({ afterSeq: input.afterSeq, headSeq: input.afterSeq, protocol });
    return { unsubscribe() {} };
  };
  const { result, rerender } = renderHook(
    ({ sort }) =>
      useDatabaseTableSession(
        handle,
        tableId,
        undefined,
        sort ? [{ columnId: nameColumnId, direction: "desc" }] : undefined,
        projection
      ),
    { initialProps: { sort: false } }
  );
  await waitFor(() => expect(accept).toBeDefined());
  act(() => accept?.());
  accept = undefined;
  const views = handle.extensions!.views!;
  const { common } = await views.listViews(tableId);
  await views.saveView(
    tableId,
    common.id,
    { name: "Changed", config: common.config, expectedRevision: common.revision },
    ctx()
  );
  rerender({ sort: true });
  await waitFor(() => expect(accept).toBeDefined());
  expect(result.current.viewVersion).toBe(0);
  act(() => accept?.());
  expect(result.current.viewVersion).toBe(1);
});

afterEach(cleanup);

it("exposes views to readers and tracks ordered invalidation and reconnect without retrying revocation", async () => {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(base);
  const projection = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const handle = await base.openProjection!(projection);
  const views = {
    listViews: vi.fn(),
    createView: vi.fn(),
    saveView: vi.fn(),
    deleteView: vi.fn(),
    setLastView: vi.fn(),
    subscribePersonal: vi.fn(),
  };
  const protocol = {
    ...(await handle.describeProtocol()),
    capabilities: [...(await handle.describeProtocol()).capabilities, "namedViewsV1" as const],
  };
  let observer!: SubscriptionObserver;
  let seq = 0;
  const unsubscribe = vi.fn();
  const bridge = {
    ...handle,
    extensions: { ...handle.extensions, views },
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
  act(() => observer.ready({ afterSeq: seq, headSeq: seq, protocol }));
  await waitFor(() => expect(result.current.views).not.toBeNull());
  expect(result.current.viewVersion).toBe(0);
  act(() =>
    observer.event({
      tableId,
      seq: seq + 1,
      prevSeq: seq || null,
      txId: "tx",
      kind: "invalidate",
      originSessionId: null,
      operationId: null,
      receipt: null,
      events: [],
    })
  );
  expect(result.current.viewVersion).toBe(1);
  act(() => {
    observer.status("connecting");
    observer.ready({ afterSeq: seq, headSeq: seq, protocol });
  });
  expect(result.current.viewVersion).toBe(2);
  act(() => observer.reset({ code: "permission_lost" }));
  await waitFor(() => expect(result.current.data.phase).toBe("broken"));
  expect(bridge.subscribeTable).toHaveBeenCalledOnce();
  expect(unsubscribe).toHaveBeenCalledOnce();
});
