// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BridgeError, DBX_REVISION } from "../src/database/bridge";
import type { BridgeColumn, DatabaseProjection, SubscriptionObserver, TableEvent } from "../src/database/bridge";
import { OptionPickerList } from "../src/database/grid/cells/OptionPickerList";
import { useGridRefTables } from "../src/database/grid/use-grid-ref-tables";
import { refEntryKey, refEntryOf, useRefTables } from "../src/database/grid/use-ref-tables";
import { newMutationContext } from "../src/database/use-database-table";

const EXACT = { revision: DBX_REVISION, scalarProfile: "exact-v1" } satisfies DatabaseProjection;

afterEach(cleanup);

async function catalog(onSubscribe?: (observer: SubscriptionObserver, index: number) => void) {
  const base = createMemoryDatabaseBridge();
  const { id: tableId } = (await base.createTable({ name: "Catalog" }, newMutationContext())).result;
  const { rows } = (
    await base.batchRows(tableId, { ops: [{ op: "create", row: {}, beforeRowId: null }] }, newMutationContext())
  ).result;
  const rowId = rows[0]!.id;
  const column: BridgeColumn = { id: "status", name: "Status", type: "text", refKind: "enum", refTableId: tableId };
  const entry = refEntryOf(column)!;
  const key = refEntryKey(entry);
  const classic = await base.describeProtocol();
  const protocol = { ...classic, projection: EXACT };
  const ready = { afterSeq: 0, headSeq: 0, protocol };
  const event: TableEvent = {
    kind: "invalidate",
    tableId,
    seq: 1,
    prevSeq: null,
    txId: "refresh",
    originSessionId: null,
    operationId: null,
    receipt: null,
    events: [],
  };
  const subscriptions: { observer: SubscriptionObserver; unsubscribe: ReturnType<typeof vi.fn> }[] = [];
  const bridge = {
    ...base,
    describeProtocol: vi.fn(async () => protocol),
    snapshotTable: vi.fn(base.snapshotTable),
    resolveRowDisplay: vi.fn(async () => ({ [rowId]: "Available" })),
    subscribeTable: vi.fn((_table: string, _input: { afterSeq: number }, observer: SubscriptionObserver) => {
      const unsubscribe = vi.fn();
      subscriptions.push({ observer, unsubscribe });
      onSubscribe?.(observer, subscriptions.length - 1);
      return { unsubscribe };
    }),
  };
  const mount = (expectedProjection?: DatabaseProjection) =>
    renderHook(() => useRefTables(bridge, [entry], expectedProjection));
  const subscription = async (index = 0) => {
    await waitFor(() => expect(subscriptions[index]).toBeDefined());
    return subscriptions[index]!;
  };
  return { bridge, classic, column, entry, event, key, mount, ready, rowId, subscription };
}

describe("projected reference catalogs", () => {
  it("loads picker choices from the scoped bridge only after matching ready", async () => {
    const { bridge, column, key, ready, rowId, subscription } = await catalog();
    const pick = vi.fn();
    const clear = vi.fn();
    const end = vi.fn();
    function Picker() {
      const { refTableData } = useGridRefTables(bridge, [column], EXACT);
      const { rowIds, displays, loading } = refTableData[key]!;
      const options = rowIds.map((id) => ({ value: id, label: displays[id] ?? id }));
      return (
        <OptionPickerList
          options={options}
          multi={false}
          values={[rowId]}
          loading={loading}
          onPick={pick}
          onToggle={pick}
          onClear={clear}
          onEditEnd={end}
        />
      );
    }
    const { container, findByText } = render(<Picker />);
    const { observer } = await subscription();
    expect(container.querySelector('[data-slot="docblocks/database-picker-loading"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="docblocks/database-enum-picker-clear"]')).toBeNull();
    expect(bridge.resolveRowDisplay).not.toHaveBeenCalled();

    act(() => observer.ready(ready));
    expect(await findByText("Available")).toBeTruthy();
    expect(bridge.describeProtocol).not.toHaveBeenCalled();
  });

  it.each(["connecting", "closed"] as const)("drops choices and ignores stale loads on %s", async (status) => {
    const { bridge, event, key, mount, ready, rowId, subscription } = await catalog();
    const { result } = mount(EXACT);
    const { observer } = await subscription();
    act(() => observer.ready(ready));
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));

    let release!: (labels: Record<string, string>) => void;
    const delayed = new Promise<Record<string, string>>((resolve) => {
      release = resolve;
    });
    bridge.resolveRowDisplay.mockImplementationOnce(() => delayed);
    act(() => observer.event(event));
    await waitFor(() => expect(bridge.resolveRowDisplay).toHaveBeenCalledTimes(2));
    act(() => {
      if (status === "closed") observer.error(new BridgeError("transient", "Connection interrupted"));
      observer.status(status);
    });
    expect(result.current[key]).toMatchObject({ loading: true, rowIds: [], displays: {}, colors: {} });

    bridge.resolveRowDisplay.mockResolvedValueOnce({ [rowId]: "Reconnected" });
    act(() => observer.ready(ready));
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Reconnected"));
    await act(async () => release({ [rowId]: "Stale" }));
    expect(result.current[key]?.displays[rowId]).toBe("Reconnected");
  });

  it.each(["early event", "mismatch"] as const)("stops a reconnected subscription on %s", async (kind) => {
    const { classic, event, key, mount, ready, rowId, subscription } = await catalog();
    const { result } = mount(EXACT);
    const { observer, unsubscribe } = await subscription();
    act(() => observer.ready(ready));
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));
    act(() => {
      observer.status("connecting");
      observer.status("live");
      if (kind === "early event") observer.event(event);
      else observer.ready({ ...ready, protocol: classic });
      observer.ready(ready);
    });
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(result.current[key]).toMatchObject({ loading: true, rowIds: [] });
  });

  it.each(["mismatch", "error", "event"] as const)(
    "stops on synchronous %s before receiving the handle",
    async (kind) => {
      const fixture = await catalog((observer) => {
        if (kind === "mismatch") observer.ready({ ...fixture.ready, protocol: fixture.classic });
        if (kind === "error") observer.error(new BridgeError("transient", "Subscription failed"));
        if (kind === "event") observer.event(fixture.event);
        observer.ready(fixture.ready);
      });
      const { bridge, key, mount, subscription } = fixture;
      const { result, unmount } = mount(EXACT);
      const { unsubscribe } = await subscription();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(bridge.resolveRowDisplay).not.toHaveBeenCalled();
      expect(result.current[key]).toMatchObject({ loading: true, rowIds: [] });
      unmount();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    }
  );

  it("drops an initially ready subscription on synchronous reset, then waits for its replacement", async () => {
    const fixture = await catalog((observer, index) => {
      if (index !== 0) return;
      observer.ready(fixture.ready);
      observer.reset({ code: "replay_expired" });
    });
    const { bridge, key, mount, ready, rowId, subscription } = fixture;
    const { result } = mount(EXACT);
    const first = await subscription();
    const second = await subscription(1);
    expect(first.unsubscribe).toHaveBeenCalledTimes(1);
    expect(result.current[key]).toMatchObject({ loading: true, rowIds: [] });
    expect(bridge.resolveRowDisplay).not.toHaveBeenCalled();
    act(() => second.observer.ready(ready));
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));
  });

  it("drops an unavailable catalog instead of exposing an editable empty one", async () => {
    const { bridge, event, key, mount, ready, rowId, subscription } = await catalog();
    const { result } = mount(EXACT);
    const { observer, unsubscribe } = await subscription();
    act(() => observer.ready(ready));
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));

    bridge.resolveRowDisplay.mockRejectedValueOnce(new BridgeError("forbidden", "Catalog access lost"));
    act(() => observer.event(event));
    await waitFor(() => expect(result.current[key]).toMatchObject({ loading: true, rowIds: [], displays: {} }));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("discards data from another scoped bridge in the first render after switching bridges", async () => {
    const first = await catalog();
    const second = await catalog();
    const renders: Array<string[] | undefined> = [];
    const { result, rerender } = renderHook(
      ({ bridge }) => {
        const refs = useRefTables(bridge, [first.entry], EXACT);
        renders.push(refs[first.key]?.rowIds);
        return refs;
      },
      { initialProps: { bridge: first.bridge } }
    );
    const { observer } = await first.subscription();
    act(() => observer.ready(first.ready));
    await waitFor(() => expect(result.current[first.key]?.rowIds).toEqual([first.rowId]));
    renders.length = 0;
    rerender({ bridge: second.bridge });
    expect(renders[0]).toEqual([]);
  });

  it("continues to load classic reference data without any ready callback", async () => {
    const { key, mount, rowId } = await catalog();
    const { result } = mount();
    await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));
  });

  it.each(["watch", "refresh", "ready", "missing payload"] as const)(
    "clears classic choices on %s protocol mismatch",
    async (source) => {
      const { bridge, classic, event, key, mount, ready, rowId, subscription } = await catalog();
      const { result } = mount();
      const { observer, unsubscribe } = await subscription();
      await waitFor(() => expect(result.current[key]?.displays[rowId]).toBe("Available"));
      const mismatch = new BridgeError("protocol_mismatch", "The catalog is incompatible");
      act(() => {
        if (source === "watch") observer.error(mismatch);
        else if (source === "missing payload") observer.ready(null as unknown as typeof ready);
        else if (source === "ready") observer.ready({ ...ready, protocol: { ...classic, retryHorizonSeconds: NaN } });
        else {
          bridge.resolveRowDisplay.mockRejectedValueOnce(mismatch);
          observer.event(event);
        }
      });
      await waitFor(() => expect(result.current[key]).toMatchObject({ loading: true, rowIds: [], displays: {} }));
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      const reads = bridge.resolveRowDisplay.mock.calls.length;
      await act(async () => observer.event(event));
      expect(bridge.resolveRowDisplay).toHaveBeenCalledTimes(reads);
    }
  );
});
