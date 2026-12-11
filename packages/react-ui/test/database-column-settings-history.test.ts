// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { isBridgeError } from "../src/database/bridge";
import type { Column, DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

afterEach(cleanup);

async function seedSettingsTables(settings: Partial<Pick<Column, "numberDisplay" | "operators">> = {}) {
  const base = createMemoryDatabaseBridge();
  const tableId = (await base.createTable({ name: "Prices" }, ctx())).result.id;
  const otherId = (await base.createTable({ name: "Other prices" }, ctx())).result.id;
  const spec = { name: "Price", type: "numeric", position: 0, nullable: true, ...settings };
  const columnId = (await base.createColumn(tableId, { column: spec }, ctx())).result.id;
  await base.createColumn(otherId, { column: spec }, ctx());
  const otherBefore = await base.describeTable(otherId);
  const readColumn = async () => (await base.describeTable(tableId)).columns.find((column) => column.id === columnId)!;
  return { base, tableId, columnId, otherId, otherBefore, readColumn };
}

describe("column settings history", () => {
  it("undoes the first number format to wire absence and redoes it", async () => {
    const { base, tableId, columnId, otherId, otherBefore, readColumn } = await seedSettingsTables();
    const { result } = renderHook(() => useDatabaseTable(base, tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const settings = { decimals: 2, prefix: "$", operators: ["is"] };
    await act(() => result.current.updateColumn(columnId, settings));
    expect(result.current.canUndo).toBe(true);
    expect(await readColumn()).toMatchObject({ numberDisplay: { decimals: 2, prefix: "$" }, operators: ["is"] });
    await act(() => result.current.undo());
    const restored = await readColumn();
    expect(restored).not.toHaveProperty("numberDisplay");
    expect(restored).not.toHaveProperty("operators");
    expect(result.current.canRedo).toBe(true);
    await act(() => result.current.redo());
    expect(await readColumn()).toMatchObject({ numberDisplay: { decimals: 2, prefix: "$" }, operators: ["is"] });
    expect(result.current.canUndo).toBe(true);
    expect(await base.describeTable(otherId)).toEqual(otherBefore);
  });

  it("keeps an independently introduced nested key when a reset conflicts", async () => {
    const { base, tableId, columnId, otherId, otherBefore, readColumn } = await seedSettingsTables();
    let undoing = false;
    let conflicts = 0;
    const bridge: DatabaseBridge = {
      ...base,
      async updateColumn(targetTableId, targetColumnId, patch, context) {
        expect([targetTableId, targetColumnId]).toEqual([tableId, columnId]);
        if (undoing) {
          undoing = false;
          await base.updateColumn(tableId, columnId, { numberDisplay: { decimals: 2, suffix: " net" } }, ctx());
        }
        try {
          return await base.updateColumn(targetTableId, targetColumnId, patch, context);
        } catch (error) {
          if (isBridgeError(error) && error.code === "conflict") conflicts++;
          throw error;
        }
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
    undoing = true;
    await act(() => result.current.undo());
    expect(conflicts).toBe(1);
    expect((await readColumn()).numberDisplay).toEqual({ suffix: " net" });
    await act(() => result.current.redo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 2, suffix: " net" });
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({ suffix: " net" });
    expect(await base.describeTable(otherId)).toEqual(otherBefore);
  });

  it("rebases an edit, its undo and its redo over peer changes to the same number display", async () => {
    const { base, tableId, columnId, otherId, otherBefore, readColumn } = await seedSettingsTables({
      numberDisplay: { decimals: 0, prefix: "$", thousands: true },
    });
    let peerDisplay: Column["numberDisplay"];
    let conflicts = 0;
    const bridge: DatabaseBridge = {
      ...base,
      async updateColumn(targetTableId, targetColumnId, patch, context) {
        expect([targetTableId, targetColumnId]).toEqual([tableId, columnId]);
        if (peerDisplay !== undefined) {
          const numberDisplay = { ...(await readColumn()).numberDisplay, ...peerDisplay };
          peerDisplay = undefined;
          await base.updateColumn(tableId, columnId, { numberDisplay }, ctx());
        }
        try {
          return await base.updateColumn(targetTableId, targetColumnId, patch, context);
        } catch (error) {
          if (isBridgeError(error) && error.code === "conflict") conflicts++;
          throw error;
        }
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    peerDisplay = { decimals: 4, prefix: "EUR " };
    await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
    expect(conflicts).toBe(1);
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 2, prefix: "EUR ", thousands: true });
    expect(result.current.canUndo).toBe(true);
    expect(await base.describeTable(otherId)).toEqual(otherBefore);

    peerDisplay = { suffix: " net" };
    await act(() => result.current.undo());
    expect(conflicts).toBe(2);
    expect((await readColumn()).numberDisplay).toEqual({
      decimals: 4,
      prefix: "EUR ",
      thousands: true,
      suffix: " net",
    });
    expect(result.current.canRedo).toBe(true);
    expect(await base.describeTable(otherId)).toEqual(otherBefore);

    peerDisplay = { decimals: 3, prefix: "GBP ", thousands: false };
    await act(() => result.current.redo());
    expect(conflicts).toBe(3);
    expect((await readColumn()).numberDisplay).toEqual({
      decimals: 2,
      prefix: "GBP ",
      thousands: false,
      suffix: " net",
    });
    expect(result.current.canUndo).toBe(true);
    expect(await base.describeTable(otherId)).toEqual(otherBefore);

    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({
      decimals: 3,
      prefix: "GBP ",
      thousands: false,
      suffix: " net",
    });
    expect(await base.describeTable(otherId)).toEqual(otherBefore);
  });

  it("preserves a peer's display column when retrying a reference edit", async () => {
    const { base, tableId, columnId, otherId, otherBefore, readColumn } = await seedSettingsTables();
    const reference = { kind: "row", tableId: otherId, many: false } as const;
    await base.updateColumn(tableId, columnId, { reference }, ctx());
    const displayColumnId = otherBefore.columns[0]!.id;
    let write = 0;
    const bridge: DatabaseBridge = {
      ...base,
      async updateColumn(targetTableId, targetColumnId, patch, context) {
        if (++write === 1) {
          await base.updateColumn(tableId, columnId, { reference: { ...reference, displayColumnId } }, ctx());
        }
        return base.updateColumn(targetTableId, targetColumnId, patch, context);
      },
    };
    const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
    await waitFor(() => expect(result.current.phase).toBe("ready"));

    await act(() => result.current.updateColumn(columnId, { refMany: true, refColorColumn: displayColumnId }));
    expect(write).toBe(2);
    expect((await readColumn()).reference).toEqual({
      ...reference,
      many: true,
      displayColumnId,
      colorColumnId: displayColumnId,
    });
    await act(() => result.current.undo());
    expect((await readColumn()).reference).toEqual({ ...reference, displayColumnId });
    expect(await base.describeTable(otherId)).toEqual(otherBefore);
  });
});
