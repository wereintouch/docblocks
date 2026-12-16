// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { deferred, seed } from "./database-stream-recovery.helpers";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function setup() {
  const bridge = createMemoryDatabaseBridge({ retryHorizonSeconds: 300 });
  const { tableId } = await seed(bridge);
  const commit = bridge.batchRows.bind(bridge);
  const write = vi.spyOn(bridge, "batchRows");
  const status = vi.spyOn(bridge, "getOperationStatus");
  const originalSnapshot = bridge.snapshotTable.bind(bridge);
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  return { bridge, write, status, snapshot, result, commit, originalSnapshot };
}

it("reconciles an out-of-horizon insert and only submits a fresh operation on explicit user action", async () => {
  const { write, status, snapshot, result } = await setup();
  const serverTime = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(serverTime - 301_000);
  write.mockImplementationOnce(async (_table, _input, context) => {
    if (serverTime - Date.parse(context.issuedAt) > 300_000) throw new BridgeError("idempotency_expired", "410");
    throw new Error("Expected an expired context");
  });
  snapshot.mockClear();
  await act(async () => {
    await expect(result.current.insertRow()).rejects.toMatchObject({ code: "idempotency_expired" });
  });
  const expired = write.mock.calls[0]![2];
  expect(status.mock.calls).toEqual([[expired.operationId]]);
  expect(snapshot).toHaveBeenCalledOnce();
  expect(result.current.error).toMatch(/device|устройств/i);
  expect(write).toHaveBeenCalledOnce();
  vi.setSystemTime(serverTime);
  await act(async () => {
    await result.current.insertRow();
  });
  expect(write.mock.calls[1]![2].operationId).not.toBe(expired.operationId);
  expect(result.current.rows).toHaveLength(3);
});

it("blocks edits and drops old history until a terminal failure has a new snapshot", async () => {
  const { write, snapshot, result, originalSnapshot } = await setup();
  await act(async () => {
    await result.current.insertRow();
  });
  expect(result.current.canUndo).toBe(true);
  const { gate, release } = deferred();
  snapshot.mockImplementationOnce(async (...args) => {
    await gate;
    return originalSnapshot(...args);
  });
  write.mockRejectedValueOnce(new BridgeError("operation_unknown", "unknown"));
  await act(async () => {
    await expect(result.current.insertRow()).rejects.toMatchObject({ code: "operation_unknown" });
  });
  expect(result.current.canUndo).toBe(false);
  await act(async () => {
    await expect(result.current.insertRow()).rejects.toMatchObject({ code: "conflict" });
  });
  expect(write).toHaveBeenCalledTimes(2);
  await act(async () => {
    release();
    await gate;
  });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  await act(async () => {
    await result.current.insertRow();
  });
  expect(result.current.rows).toHaveLength(4);
});

it("retires an expired table rename and waits for an explicit new request", async () => {
  const { bridge, status, snapshot, result } = await setup();
  const rename = vi.spyOn(bridge, "renameTable").mockRejectedValueOnce(new BridgeError("idempotency_expired", "410"));
  snapshot.mockClear();
  await act(async () => {
    await expect(result.current.renameTable("New name")).rejects.toMatchObject({ code: "idempotency_expired" });
  });
  const originalId = rename.mock.calls[0]![2].operationId;
  expect(status.mock.calls).toEqual([[originalId]]);
  expect(snapshot).toHaveBeenCalledOnce();
  expect(rename).toHaveBeenCalledOnce();
  await act(async () => result.current.renameTable("New name"));
  expect(rename.mock.calls[1]![2].operationId).not.toBe(originalId);
  expect(result.current.table?.name).toBe("New name");
});

it("recovers a committed insert from its retained status without a duplicate", async () => {
  const { write, commit, status, result } = await setup();
  write.mockImplementationOnce(async (...args) => {
    await commit(...args);
    throw new BridgeError("operation_unknown", "unknown");
  });
  await act(async () => {
    await result.current.insertRow();
  });
  expect(status.mock.calls).toEqual([[write.mock.calls[0]![2].operationId]]);
  expect(write).toHaveBeenCalledOnce();
  expect(result.current.rows).toHaveLength(3);
  await act(async () => result.current.undo());
  expect(result.current.rows).toHaveLength(2);
});

it("checks status instead of sending a retained redo past the negotiated horizon", async () => {
  const { write, status, result } = await setup();
  await act(async () => {
    await result.current.insertRow();
  });
  await act(async () => result.current.undo());
  write.mockRejectedValueOnce(new BridgeError("timeout", "lost"));
  await act(async () => result.current.redo());
  expect(result.current.canRedo).toBe(true);
  const attempt = write.mock.calls.at(-1)![2];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(attempt.issuedAt) + 301_000);
  write.mockClear();
  await act(async () => result.current.redo());
  expect(status.mock.calls).toEqual([[attempt.operationId]]);
  expect(result.current.canRedo).toBe(false);
  expect(result.current.errorCode).toBe("idempotency_expired");
  await act(async () => result.current.redo());
  expect(write).not.toHaveBeenCalled();
});
