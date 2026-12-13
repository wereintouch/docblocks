import { afterEach, describe, expect, it, vi } from "vitest";

async function setupPersistentBridgeTest() {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      storage.set(key, value);
    }),
  };

  async function loadBridge() {
    // Dependencies initialize in Node before the bridge reads browser storage.
    vi.unstubAllGlobals();
    vi.resetModules();
    const module = await import("../src/persistent-bridge");
    vi.stubGlobal("window", { localStorage, setTimeout, clearTimeout });
    return module;
  }

  const { persistentDatabaseBridge: bridge, newMutationContext } = await loadBridge();
  const table = await bridge.createTable({ name: "People" }, newMutationContext());
  const tableId = table.result.id;
  const column = await bridge.createColumn(
    tableId,
    { column: { name: "Name", type: "text", position: 0, nullable: true } },
    newMutationContext()
  );
  await vi.runAllTimersAsync();
  expect(localStorage.setItem).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
  localStorage.setItem.mockClear();

  const baseline = await bridge.snapshotTable(tableId, {});
  expect(baseline.page.rows).toEqual([]);
  return { bridge, newMutationContext, tableId, columnId: column.result.id, baseline, localStorage, loadBridge };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("persistent database bridge", () => {
  it("persists a committed row when a live observer throws, without another mutation", async () => {
    const { bridge, newMutationContext, tableId, columnId, baseline, localStorage, loadBridge } =
      await setupPersistentBridgeTest();
    const mutation = newMutationContext();
    const failure = new Error("Observer failed");
    const event = vi.fn(() => {
      throw failure;
    });
    const subscription = bridge.subscribeTable(
      tableId,
      { afterSeq: baseline.page.asOfSeq },
      { event, ready: vi.fn(), status: vi.fn(), error: vi.fn(), reset: vi.fn() }
    );
    const cells = { [columnId]: "Ada" };
    try {
      await expect(bridge.batchRows(tableId, { ops: [{ op: "create", row: cells }] }, mutation)).rejects.toMatchObject({
        code: "unavailable",
        message: "The request failed.",
      });
    } finally {
      subscription.unsubscribe();
    }
    expect(event).toHaveBeenCalledTimes(1);
    const { page } = await bridge.snapshotTable(tableId, {});
    expect(page.rows).toMatchObject([{ cells }]);
    const row = page.rows[0]!;
    await expect(bridge.getOperationStatus(mutation.operationId)).resolves.toMatchObject({
      state: "committed",
      receipt: { operationId: mutation.operationId, result: { rows: [row] } },
    });

    await vi.runAllTimersAsync();
    const { persistentDatabaseBridge: reloadedBridge } = await loadBridge();
    expect(reloadedBridge).not.toBe(bridge);
    const reloaded = await reloadedBridge.snapshotTable(tableId, {});
    expect(reloaded.page.rows).toMatchObject([{ id: row.id, cells }]);
    expect(localStorage.setItem).toHaveBeenCalledTimes(1);
  });

  it("does not save or change rows when a write is rejected before commit", async () => {
    const { bridge, newMutationContext, tableId, baseline, localStorage } = await setupPersistentBridgeTest();
    const mutation = newMutationContext();
    await expect(
      bridge.batchRows(tableId, { ops: [{ op: "create", row: { missing: "Ada" } }] }, mutation)
    ).rejects.toMatchObject({ code: "invalid_column" });
    await expect(bridge.getOperationStatus(mutation.operationId)).rejects.toMatchObject({ code: "operation_unknown" });
    expect(vi.getTimerCount()).toBe(0);
    await vi.runAllTimersAsync();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    await expect(bridge.snapshotTable(tableId, {})).resolves.toEqual(baseline);
  });
});
