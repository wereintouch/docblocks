import { DBX_REVISION } from "docblocks-react-ui";
import type { SubscriptionObserver } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { type MemoryBridgeOptions, createMemoryDatabaseBridge } from "../src/memory-bridge";
import { withFormulaProjection } from "../src/memory-bridge/formula-demo";
import { ctx } from "./database-bridge-helpers";

const offer = { revision: DBX_REVISION, scalarProfile: "exact-v1" } as const;

function observer() {
  return {
    ready: vi.fn(),
    event: vi.fn(),
    status: vi.fn(),
    error: vi.fn(),
    reset: vi.fn(),
  } satisfies SubscriptionObserver;
}

async function setup() {
  const physical = vi.fn<NonNullable<MemoryBridgeOptions["onSubscribe"]>>();
  const memory = createMemoryDatabaseBridge({ onSubscribe: physical });
  const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
  const projected = await withFormulaProjection(memory, true).openProjection!(offer);
  const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
  return { memory, tableId, physical, projected, baseline };
}

describe("shared feed lifecycle", () => {
  it("detaches all listeners before terminal callbacks can mutate the table", async () => {
    const { memory, tableId, physical, projected, baseline } = await setup();
    const first = observer();
    const second = observer();
    first.reset.mockImplementation(() => {
      void memory.renameTable(tableId, { name: "Reentrant" }, ctx());
    });
    projected.subscribeTable(tableId, { afterSeq: baseline }, first);
    projected.subscribeTable(tableId, { afterSeq: baseline }, second);
    physical.mock.calls[0]![2].reset({ code: "replay_expired" });
    expect(first.event).not.toHaveBeenCalled();
    expect(second.event).not.toHaveBeenCalled();
    expect(second.reset).toHaveBeenCalledOnce();
  });

  it("removes a physical subscription when its initial observer throws", async () => {
    const { memory, tableId, projected, baseline } = await setup();
    const broken = observer();
    broken.ready.mockImplementation(() => {
      throw new Error("ready failed");
    });
    for (let i = 0; i < 65; i++) {
      expect(() => projected.subscribeTable(tableId, { afterSeq: baseline }, broken)).toThrow("ready failed");
    }
    const healthy = observer();
    const handle = projected.subscribeTable(tableId, { afterSeq: baseline }, healthy);
    expect(healthy.status).toHaveBeenLastCalledWith("live");
    await memory.renameTable(tableId, { name: "Updated" }, ctx());
    expect(broken.event).not.toHaveBeenCalled();
    handle.unsubscribe();
  });

  it("rolls back a late listener whose callback throws", async () => {
    const { memory, tableId, projected, baseline, physical } = await setup();
    const first = projected.subscribeTable(tableId, { afterSeq: baseline }, observer());
    const broken = observer();
    broken.ready.mockImplementation(() => {
      throw new Error("ready failed");
    });
    expect(() => projected.subscribeTable(tableId, { afterSeq: baseline }, broken)).toThrow("ready failed");
    await memory.renameTable(tableId, { name: "Updated" }, ctx());
    expect(broken.event).not.toHaveBeenCalled();
    first.unsubscribe();
    const next = projected.subscribeTable(tableId, { afterSeq: baseline }, observer());
    expect(physical).toHaveBeenCalledTimes(2);
    next.unsubscribe();
  });

  it("forwards physical transitions after the first listener leaves and holds late readiness while disconnected", async () => {
    const { physical, tableId, projected, baseline } = await setup();
    const first = projected.subscribeTable(tableId, { afterSeq: baseline }, observer());
    const remaining = observer();
    const second = projected.subscribeTable(tableId, { afterSeq: baseline }, remaining);
    first.unsubscribe();
    const source = physical.mock.calls[0]![2];
    source.status("connecting");
    const late = observer();
    const third = projected.subscribeTable(tableId, { afterSeq: baseline }, late);
    expect(remaining.status).toHaveBeenLastCalledWith("connecting");
    expect(late.ready).not.toHaveBeenCalled();
    expect(late.status).not.toHaveBeenCalledWith("live");
    source.ready({ afterSeq: baseline, headSeq: baseline, protocol: remaining.ready.mock.calls[0]![0].protocol });
    source.status("live");
    expect(remaining.ready).toHaveBeenCalledTimes(2);
    expect(remaining.status).toHaveBeenLastCalledWith("live");
    expect(late.ready).toHaveBeenCalledOnce();
    expect(late.status).toHaveBeenLastCalledWith("live");
    second.unsubscribe();
    third.unsubscribe();
  });

  it("replays independently after a reentrant ready mutation", async () => {
    const { memory, tableId, projected, baseline } = await setup();
    await memory.renameTable(tableId, { name: "One" }, ctx());
    const first = observer();
    let lateHandle: ReturnType<typeof projected.subscribeTable> | undefined;
    const late = observer();
    first.ready.mockImplementationOnce(() => {
      void memory.renameTable(tableId, { name: "Two" }, ctx());
      lateHandle = projected.subscribeTable(tableId, { afterSeq: baseline + 1 }, late);
    });
    const handle = projected.subscribeTable(tableId, { afterSeq: baseline }, first);
    expect(first.event.mock.calls.map(([event]) => event.seq)).toEqual([baseline + 1, baseline + 2]);
    expect(late.event.mock.calls.map(([event]) => event.seq)).toEqual([baseline + 2]);
    handle.unsubscribe();
    lateHandle?.unsubscribe();
  });
});
