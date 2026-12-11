// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { BridgeError, useTableList } from "../src";
import type { DatabaseBridge, MutationContext, TableRef } from "../src";
import { newMutationContext } from "../src/database/use-database-table";

// The radix primitives drive the grid's interactions through the
// pointer-capture API (setPointerCapture / hasPointerCapture), which jsdom
// does not implement. The stubs keep the gestures testable in the unit
// suite (the database block suite's parity).
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => cleanup());

/** The write context (a fresh operation id per call). */
function ctx(): MutationContext {
  return newMutationContext();
}

describe("useTableList (the catalog's read + the create / rename's mutations)", () => {
  it("the catalog's read + the own's mutations' auto-refresh + the manual's refresh", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = (await bridge.createTable({ name: "Seeded" }, ctx())).result;

    const { result } = renderHook(() => useTableList(bridge));
    expect(result.current.tables).toBeNull();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tables).toEqual([seeded]);
    expect(result.current.error).toBeNull();

    // The create: the fresh's operationId per op; the catalog's auto-refresh
    // stands the new table's entry.
    let created: TableRef;
    await act(async () => {
      created = await result.current.create("Created");
    });
    expect(created!.name).toBe("Created");
    await waitFor(() => expect(result.current.tables?.map((entry) => entry.name)).toEqual(["Seeded", "Created"]));

    // The rename: the same's stand.
    await act(async () => {
      await result.current.rename(created!.id, "Renamed");
    });
    await waitFor(() => expect(result.current.tables?.map((entry) => entry.name)).toEqual(["Seeded", "Renamed"]));

    // The external's mutation stands the catalog unchanged (the contract's
    // catalog stands no push) — the manual's refresh re-reads it.
    await bridge.createTable({ name: "External" }, ctx());
    expect(result.current.tables?.map((entry) => entry.name)).toEqual(["Seeded", "Renamed"]);
    await act(async () => {
      await result.current.refresh();
    });
    await waitFor(() =>
      expect(result.current.tables?.map((entry) => entry.name)).toEqual(["Seeded", "Renamed", "External"])
    );
  });

  it.each(["relink", "relink back", "unmount"])(
    "does not dispatch pending catalog writes after %s",
    async (transition) => {
      const a = createMemoryDatabaseBridge();
      const b = createMemoryDatabaseBridge();
      const seeded = (await a.createTable({ name: "Original" }, ctx())).result;
      const { result, rerender, unmount } = renderHook(({ bridge }) => useTableList(bridge), {
        initialProps: { bridge: a },
      });
      await waitFor(() => expect(result.current.tables).toEqual([seeded]));
      const descriptor = await a.describeProtocol();
      let release!: () => void;
      const delay = new Promise<void>((resolve) => {
        release = resolve;
      });
      const negotiate = async () => {
        await delay;
        return descriptor;
      };
      vi.spyOn(a, "describeProtocol").mockImplementationOnce(negotiate).mockImplementationOnce(negotiate);
      const writes = Promise.allSettled([result.current.create("Unsent"), result.current.rename(seeded.id, "Unsent")]);
      if (transition === "unmount") unmount();
      else {
        rerender({ bridge: b });
        await waitFor(() => expect(result.current.tables).toEqual([]));
        if (transition === "relink back") rerender({ bridge: a });
      }
      release();
      const outcomes = await act(async () => await writes);
      expect(await a.listTables()).toEqual([seeded]);
      expect(await b.listTables()).toEqual([]);
      for (const outcome of outcomes)
        expect(outcome).toMatchObject({ status: "rejected", reason: expect.any(BridgeError) });
    }
  );

  it("returns a dispatched create result without refreshing a later session on the same bridge", async () => {
    const a = createMemoryDatabaseBridge();
    const b = createMemoryDatabaseBridge();
    const list = vi.spyOn(a, "listTables");
    const createTable = a.createTable;
    let release!: () => void;
    const delay = new Promise<void>((resolve) => {
      release = resolve;
    });
    const create = vi.spyOn(a, "createTable").mockImplementationOnce(async (...args) => {
      await delay;
      return createTable(...args);
    });
    const { result, rerender } = renderHook(({ bridge }) => useTableList(bridge), { initialProps: { bridge: a } });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const pending = result.current.create("Dispatched");
    await waitFor(() => expect(create).toHaveBeenCalledOnce());
    rerender({ bridge: b });
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender({ bridge: a });
    await waitFor(() => expect(result.current.loading).toBe(false));
    list.mockClear();
    release();
    const created = await act(async () => await pending);
    expect(created.name).toBe("Dispatched");
    expect(list).not.toHaveBeenCalled();
    expect(result.current.tables).toEqual([]);
    expect(await a.listTables()).toEqual([created]);
  });

  it("blocks catalog reads and writes when protocol negotiation fails", async () => {
    const base = createMemoryDatabaseBridge();
    const descriptor = await base.describeProtocol();
    const bridge: DatabaseBridge = {
      ...base,
      describeProtocol: async () => ({ ...descriptor, capabilities: [] }),
      listTables: vi.fn(base.listTables),
      createTable: vi.fn(base.createTable),
      renameTable: vi.fn(base.renameTable),
    };
    const { result } = renderHook(() => useTableList(bridge));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error?.code).toBe("protocol_mismatch");
    await expect(result.current.create("Blocked")).rejects.toMatchObject({ code: "protocol_mismatch" });
    await expect(result.current.rename("table-1", "Blocked")).rejects.toMatchObject({ code: "protocol_mismatch" });
    expect(bridge.listTables).not.toHaveBeenCalled();
    expect(bridge.createTable).not.toHaveBeenCalled();
    expect(bridge.renameTable).not.toHaveBeenCalled();
  });

  it("the catalog's error stand over the failed read", async () => {
    const bridge = createMemoryDatabaseBridge();
    const failing = new Proxy(bridge, {
      get(target, prop, receiver) {
        if (prop === "listTables")
          return () => Promise.reject(new BridgeError("unavailable", "the catalog's read failed"));
        return Reflect.get(target, prop, receiver);
      },
    }) as DatabaseBridge;

    const { result } = renderHook(() => useTableList(failing));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tables).toBeNull();
    expect(result.current.error?.code).toBe("unavailable");
  });
});
