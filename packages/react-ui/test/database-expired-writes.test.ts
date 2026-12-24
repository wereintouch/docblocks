// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BridgeError, validateProtocolDescriptor } from "../src/database/bridge";
import { useDatabaseTable, useDatabaseTableSession } from "../src/database/use-database-table";
import { deferred, seed } from "./database-stream-recovery.helpers";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

it.each([undefined, null, "10", true, 0, -1, NaN, Infinity, 61])(
  "rejects an invalid retry horizon (%s) during negotiation",
  async (retryHorizonSeconds) => {
    const descriptor = await createMemoryDatabaseBridge().describeProtocol();
    const malformed = { ...descriptor, operationRetentionSeconds: 60, retryHorizonSeconds } as typeof descriptor;
    expect(() => validateProtocolDescriptor(malformed)).toThrow(expect.objectContaining({ code: "protocol_mismatch" }));
  }
);

it("rejects a retry horizon that overflows milliseconds even within retention", async () => {
  const descriptor = await createMemoryDatabaseBridge({
    operationRetentionSeconds: Number.MAX_VALUE,
    retryHorizonSeconds: Number.MAX_VALUE,
  }).describeProtocol();
  expect(() => validateProtocolDescriptor(descriptor)).toThrow(expect.objectContaining({ code: "protocol_mismatch" }));
});

it.each([NaN, Infinity, -1, 0])("rejects unusable operation retention (%s)", async (operationRetentionSeconds) => {
  const descriptor = await createMemoryDatabaseBridge({ operationRetentionSeconds }).describeProtocol();
  expect(() => validateProtocolDescriptor(descriptor)).toThrow(expect.objectContaining({ code: "protocol_mismatch" }));
});

it.each([0.5, 60])("accepts a positive retry horizon covered by retention (%s)", async (retryHorizonSeconds) => {
  const descriptor = await createMemoryDatabaseBridge({
    operationRetentionSeconds: 60,
    retryHorizonSeconds,
  }).describeProtocol();
  expect(validateProtocolDescriptor(descriptor)).toEqual(new Set(descriptor.capabilities));
});

it("stops before reading table data when the advertised retry horizon is invalid", async () => {
  const bridge = createMemoryDatabaseBridge({ retryHorizonSeconds: 0 });
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  const { result } = renderHook(() => useDatabaseTable(bridge, "table"));
  await waitFor(() => expect(result.current.phase).toBe("broken"));
  expect(result.current.errorCode).toBe("protocol_mismatch");
  expect(snapshot).not.toHaveBeenCalled();
});

async function setup(projected = false) {
  const memory = createMemoryDatabaseBridge({ retryHorizonSeconds: 300 });
  const { tableId } = await seed(memory);
  const offer = projected ? ({ revision: "DBX/1", scalarProfile: "exact-v1" } as const) : undefined;
  const bridge = offer ? await withFormulaProjection(memory).openProjection!(offer) : memory;
  const commit = bridge.batchRows.bind(bridge);
  const write = vi.spyOn(bridge, "batchRows");
  const status = vi.spyOn(bridge, "getOperationStatus");
  const subscribe = vi.spyOn(bridge, "subscribeTable");
  const originalSnapshot = bridge.snapshotTable.bind(bridge);
  const snapshot = vi.spyOn(bridge, "snapshotTable");
  const { result } = renderHook(() => useDatabaseTableSession(bridge, tableId, undefined, undefined, offer, true).data);
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  return { bridge, write, status, snapshot, result, commit, originalSnapshot, subscribe };
}

it("blocks the table when a subscription sends an empty ready payload", async () => {
  const { result, subscribe } = await setup();
  const observer = subscribe.mock.calls[0]![2];
  act(() => observer.ready(undefined as unknown as Parameters<typeof observer.ready>[0]));
  expect(result.current.phase).toBe("broken");
  expect(result.current.errorCode).toBe("protocol_mismatch");
  expect(result.current.table).toBeNull();
});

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

it.each([
  { seconds: 300, projected: false },
  { seconds: 1, projected: false },
  { seconds: 600, projected: false },
  { seconds: 1, projected: true },
])(
  "honors the shorter retry window on ready ($seconds seconds, projected: $projected)",
  async ({ seconds, projected }) => {
    const { bridge, write, status, result, subscribe } = await setup(projected);
    await act(async () => {
      await result.current.insertRow();
    });
    await act(async () => result.current.undo());
    write.mockRejectedValueOnce(new BridgeError("timeout", "lost"));
    await act(async () => result.current.redo());
    expect(result.current.canRedo).toBe(true);
    const attempt = write.mock.calls.at(-1)![2];
    vi.useFakeTimers({ toFake: ["Date"] });
    const [, { afterSeq }, observer] = subscribe.mock.calls[0]!;
    const protocol = { ...(await bridge.describeProtocol()), retryHorizonSeconds: seconds };
    if (projected) {
      act(() => observer.status("connecting"));
      expect(result.current.phase).toBe("loading");
    }
    await act(async () => observer.ready({ protocol, afterSeq, headSeq: afterSeq }));
    expect(result.current.phase).toBe("ready");
    vi.setSystemTime(Date.parse(attempt.issuedAt) + Math.min(seconds, 300) * 1000 + 1);
    write.mockClear();
    await act(async () => result.current.redo());
    expect(status.mock.calls).toEqual([[attempt.operationId]]);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.errorCode).toBe("idempotency_expired");
    await act(async () => result.current.redo());
    expect(write).not.toHaveBeenCalled();
  }
);
