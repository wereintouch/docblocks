import { DBX_REVISION } from "docblocks-react-ui";
import type { SubscriptionObserver } from "docblocks-react-ui";
import { describe, expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { withFormulaProjection, withViewerProjection } from "../src/memory-bridge/formula-demo";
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

describe("projected table fan-out", () => {
  it("shares one physical subscription across projection handles and releases it after the last observer", async () => {
    const memory = createMemoryDatabaseBridge();
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const bridge = withFormulaProjection(memory, true);
    const first = await bridge.openProjection!(offer);
    const second = await bridge.openProjection!(offer);
    const afterSeq = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const a = observer();
    const b = observer();
    const one = first.subscribeTable(tableId, { afterSeq }, a);
    const two = second.subscribeTable(tableId, { afterSeq }, b);
    expect(physical).toHaveBeenCalledTimes(1);
    expect(a.ready).toHaveBeenCalledWith(expect.objectContaining({ afterSeq }));
    expect(b.ready).toHaveBeenCalledWith(expect.objectContaining({ afterSeq }));
    await memory.renameTable(tableId, { name: "Updated" }, ctx());
    expect(a.event).toHaveBeenCalledTimes(1);
    expect(b.event).toHaveBeenCalledTimes(1);
    one.unsubscribe();
    await memory.renameTable(tableId, { name: "Again" }, ctx());
    expect(a.event).toHaveBeenCalledTimes(1);
    expect(b.event).toHaveBeenCalledTimes(2);
    two.unsubscribe();
  });

  it("replays a covered older snapshot and filters a higher snapshot baseline", async () => {
    const memory = createMemoryDatabaseBridge();
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const bridge = withFormulaProjection(memory, true);
    const projected = await bridge.openProjection!(offer);
    const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const a = observer();
    const first = projected.subscribeTable(tableId, { afterSeq: baseline }, a);
    await memory.renameTable(tableId, { name: "First" }, ctx());
    const newer = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const b = observer();
    const second = projected.subscribeTable(tableId, { afterSeq: baseline }, b);
    const c = observer();
    const third = projected.subscribeTable(tableId, { afterSeq: newer }, c);
    expect(physical).toHaveBeenCalledTimes(1);
    expect(b.ready).toHaveBeenCalledWith(expect.objectContaining({ afterSeq: baseline }));
    expect(b.event).toHaveBeenCalledTimes(1);
    expect(c.ready).toHaveBeenCalledWith(expect.objectContaining({ afterSeq: newer }));
    expect(c.event).not.toHaveBeenCalled();
    await memory.renameTable(tableId, { name: "Second" }, ctx());
    expect(a.event).toHaveBeenCalledTimes(2);
    expect(b.event).toHaveBeenCalledTimes(2);
    expect(c.event).toHaveBeenCalledTimes(1);
    first.unsubscribe();
    second.unsubscribe();
    third.unsubscribe();
  });

  it("defers reentrant live events until replay completes and reopens after the last unsubscribe", async () => {
    const memory = createMemoryDatabaseBridge();
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const bridge = await withFormulaProjection(memory, true).openProjection!(offer);
    const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const first = bridge.subscribeTable(tableId, { afterSeq: baseline }, observer());
    await memory.renameTable(tableId, { name: "One" }, ctx());
    await memory.renameTable(tableId, { name: "Two" }, ctx());
    const late = observer();
    late.event.mockImplementationOnce(() => {
      void memory.renameTable(tableId, { name: "Three" }, ctx());
    });
    const second = bridge.subscribeTable(tableId, { afterSeq: baseline }, late);
    expect(late.event.mock.calls.map(([event]) => event.seq)).toEqual([baseline + 1, baseline + 2, baseline + 3]);
    first.unsubscribe();
    second.unsubscribe();
    const third = bridge.subscribeTable(tableId, { afterSeq: baseline + 3 }, observer());
    expect(physical).toHaveBeenCalledTimes(2);
    third.unsubscribe();
  });

  it("resets only an expired late observer without opening a physical feed", async () => {
    const memory = createMemoryDatabaseBridge({ replayWindow: 1 });
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const bridge = await withFormulaProjection(memory, true).openProjection!(offer);
    const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const current = observer();
    const first = bridge.subscribeTable(tableId, { afterSeq: baseline }, current);
    await memory.renameTable(tableId, { name: "One" }, ctx());
    await memory.renameTable(tableId, { name: "Two" }, ctx());
    const late = observer();
    bridge.subscribeTable(tableId, { afterSeq: baseline }, late);
    expect(late.reset).toHaveBeenCalledWith({ code: "replay_expired" });
    expect(late.status).toHaveBeenLastCalledWith("closed");
    expect(late.event).not.toHaveBeenCalled();
    expect(physical).toHaveBeenCalledTimes(1);
    await memory.renameTable(tableId, { name: "Three" }, ctx());
    expect(current.event).toHaveBeenCalledTimes(3);
    first.unsubscribe();
  });

  it("replays expired receipts as invalidations", async () => {
    vi.useFakeTimers();
    try {
      const memory = createMemoryDatabaseBridge({ operationRetentionSeconds: 1 });
      const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
      const bridge = await withFormulaProjection(memory, true).openProjection!(offer);
      const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
      const first = bridge.subscribeTable(tableId, { afterSeq: baseline }, observer());
      await memory.renameTable(tableId, { name: "One" }, ctx());
      vi.advanceTimersByTime(1001);
      const late = observer();
      const second = bridge.subscribeTable(tableId, { afterSeq: baseline }, late);
      expect(late.event).toHaveBeenCalledWith(expect.objectContaining({ kind: "invalidate", receipt: null }));
      first.unsubscribe();
      second.unsubscribe();
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes every observer on a terminal reset and allows a new feed", async () => {
    const memory = createMemoryDatabaseBridge();
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const bridge = await withViewerProjection(memory).openProjection!(offer);
    const baseline = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const a = observer();
    const b = observer();
    bridge.subscribeTable(tableId, { afterSeq: baseline }, a);
    bridge.subscribeTable(tableId, { afterSeq: baseline }, b);
    physical.mock.calls[0]![2].reset({ code: "replay_expired" });
    expect(a.reset).toHaveBeenCalledOnce();
    expect(b.reset).toHaveBeenCalledOnce();
    expect(a.status).toHaveBeenLastCalledWith("closed");
    expect(b.status).toHaveBeenLastCalledWith("closed");
    const next = bridge.subscribeTable(tableId, { afterSeq: baseline }, observer());
    expect(physical).toHaveBeenCalledTimes(2);
    next.unsubscribe();
  });

  it("keeps viewer and editor physical feeds separate", async () => {
    const memory = createMemoryDatabaseBridge();
    const tableId = (await memory.createTable({ name: "Tasks" }, ctx())).result.id;
    const physical = vi.spyOn(memory, "subscribeTable");
    const editor = await withFormulaProjection(memory, true).openProjection!(offer);
    const viewer = await withViewerProjection(memory).openProjection!(offer);
    const afterSeq = (await memory.snapshotTable(tableId, {})).page.asOfSeq;
    const editorHandle = editor.subscribeTable(tableId, { afterSeq }, observer());
    const viewerHandle = viewer.subscribeTable(tableId, { afterSeq }, observer());
    expect(physical).toHaveBeenCalledTimes(2);
    editorHandle.unsubscribe();
    viewerHandle.unsubscribe();
  });
});
