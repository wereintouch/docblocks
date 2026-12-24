// @vitest-environment jsdom
import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { BridgeColumn, Column, DatabaseBridge } from "../src/database/bridge";
import {
  deferred,
  holdColumnReceipt,
  legacyBridge,
  mountGrid,
  seedSettings,
} from "./database-column-settings-history-legacy.helpers";

afterEach(cleanup);

describe("column settings history without reset capability", () => {
  it("removes a newly added number key from an existing display and preserves fresh siblings", async () => {
    const { base, tableId, columnId, readColumn, peerPatch } = await seedSettings({ decimals: 0 });
    const result = await mountGrid(legacyBridge(base), tableId);
    await act(() => result.current.updateColumn(columnId, { decimals: 2, prefix: "$" }));
    expect(result.current.canUndo).toBe(true);
    await act(() => peerPatch({ numberDisplay: { decimals: 2, prefix: "$", suffix: " net" } }));
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 0, suffix: " net" });
    expect(result.current.canRedo).toBe(true);
    await act(() => result.current.redo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 2, prefix: "$", suffix: " net" });
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 0, suffix: " net" });
  });

  it("restores an existing empty display rather than clearing it", async () => {
    const { base, tableId, columnId, readColumn } = await seedSettings({});
    const result = await mountGrid(legacyBridge(base), tableId);
    await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({});
    expect(result.current.canRedo).toBe(true);
  });

  it("removes a newly added reference key while preserving a peer's display column", async () => {
    const { base, tableId, columnId, otherId, otherColumnId, readColumn, peerPatch } = await seedSettings();
    const reference = { kind: "row", tableId: otherId, many: false } as const;
    await peerPatch({ reference });
    const otherBefore = await base.describeTable(otherId);
    const result = await mountGrid(legacyBridge(base), tableId);
    await act(() => result.current.updateColumn(columnId, { refColorColumn: otherColumnId }));
    expect(result.current.canUndo).toBe(true);
    const freshReference = { ...reference, displayColumnId: otherColumnId };
    await act(() => peerPatch({ reference: { ...freshReference, colorColumnId: otherColumnId } }));
    await act(() => result.current.undo());
    expect((await readColumn()).reference).toEqual(freshReference);
    expect(result.current.canRedo).toBe(true);
    await act(() => result.current.redo());
    expect((await readColumn()).reference).toEqual({ ...freshReference, colorColumnId: otherColumnId });
    expect(await base.describeTable(otherId)).toEqual(otherBefore);
  });

  it("rejects redo without a write when a peer clears the entire previous container", async () => {
    const { base, tableId, columnId, readColumn, peerPatch } = await seedSettings({ decimals: 0 });
    const result = await mountGrid(legacyBridge(base), tableId);
    await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
    await act(() => result.current.undo());
    expect(result.current.canRedo).toBe(true);
    await act(() => peerPatch({ clear: ["numberDisplay"] }));
    const written = await readColumn();
    await act(() => result.current.redo());
    expect(result.current.errorCode).toBe("conflict");
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    expect(await readColumn()).toEqual(written);
  });

  it.each<{ name: string; settings: Partial<BridgeColumn>; written: Partial<Column> }>([
    { name: "a number display", settings: { decimals: 2 }, written: { numberDisplay: { decimals: 2 } } },
    { name: "an operator override", settings: { operators: ["is"] }, written: { operators: ["is"] } },
    {
      name: "a reference",
      settings: { refKind: "row", refTableId: "linked", refMany: false },
      written: { reference: { kind: "row", tableId: "linked", many: false } },
    },
  ])("discards history when introducing $name that cannot be cleared", async ({ settings, written }) => {
    const { base, tableId, columnId, otherId, readColumn, peerPatch } = await seedSettings({ decimals: 0 });
    const result = await mountGrid(legacyBridge(base), tableId);
    await act(() => result.current.updateColumn(columnId, { decimals: 1 }));
    await act(() => result.current.renameTable("New prices"));
    await act(() => result.current.undo());
    expect([result.current.canUndo, result.current.canRedo]).toEqual([true, true]);
    await act(() => peerPatch({ clear: ["numberDisplay"] }));
    const patch = settings.refKind === undefined ? settings : { ...settings, refTableId: otherId };
    const expected =
      written.reference === undefined ? written : { reference: { ...written.reference, tableId: otherId } };
    await act(() => result.current.updateColumn(columnId, patch));
    expect(await readColumn()).toMatchObject(expected);
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
    const committed = await readColumn();
    await act(() => result.current.undo());
    await act(() => result.current.redo());
    expect(await readColumn()).toEqual(committed);
  });

  it("drops an older overlapping edit's late receipt and records edits started after the boundary", async () => {
    const { base, tableId, columnId, readColumn, peerPatch } = await seedSettings({ decimals: 0 });
    const held = holdColumnReceipt(legacyBridge(base), (patch) => patch.numberDisplay?.decimals === 1);
    const result = await mountGrid(held.bridge, tableId);
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.updateColumn(columnId, { decimals: 1 });
      await held.committed;
    });
    await act(() => peerPatch({ clear: ["numberDisplay"] }));
    await act(async () => {
      const update = result.current.updateColumn;
      await update(columnId, { decimals: 2 });
      await update(columnId, { decimals: 3 });
    });
    await act(async () => {
      held.release();
      await pending;
    });
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 3 });
    expect(result.current.canUndo).toBe(true);
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 2 });
    expect(result.current.canUndo).toBe(false);
  });

  it("keeps a committed row without recording its late receipt across the boundary", async () => {
    const { base, tableId, columnId } = await seedSettings();
    const committed = deferred();
    const response = deferred();
    const bridge: DatabaseBridge = {
      ...legacyBridge(base),
      async batchRows(...args) {
        const receipt = await base.batchRows(...args);
        committed.release();
        await response.promise;
        return receipt;
      },
    };
    const result = await mountGrid(bridge, tableId);
    let pending!: Promise<string>;
    await act(async () => {
      pending = result.current.insertRow({ [columnId]: 7 });
      await committed.promise;
    });
    await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
    await act(async () => {
      response.release();
      await pending;
    });
    const rowId = await pending;
    await waitFor(() => expect(result.current.rows.map((row) => row.rowId)).toEqual([rowId]));
    expect(result.current.canUndo).toBe(false);
  });
});

it.each([
  { direction: "undo", capable: false },
  { direction: "redo", capable: false },
  { direction: "undo", capable: true },
  { direction: "redo", capable: true },
] as const)("keeps history ordered across an in-flight $direction (reset capability: $capable)", async (test) => {
  const { base, tableId, columnId, readColumn } = await seedSettings();
  let hold = false;
  const heldName = test.direction === "undo" ? "Price" : "Cost";
  const held = holdColumnReceipt(test.capable ? base : legacyBridge(base), (patch) => hold && patch.name === heldName);
  const result = await mountGrid(held.bridge, tableId);
  await act(() => result.current.renameTable("New prices"));
  await act(() => result.current.renameColumn(columnId, "Cost"));
  if (test.direction === "redo") await act(() => result.current.undo());

  hold = true;
  let pending!: Promise<void>;
  await act(async () => {
    pending = result.current[test.direction]();
    await held.committed;
  });
  await act(() => result.current.updateColumn(columnId, { decimals: 2 }));
  const historyDuring = [result.current.canUndo, result.current.canRedo];
  await act(async () => {
    hold = false;
    held.release();
    await pending;
  });
  expect(historyDuring).toEqual([test.capable, false]);
  expect([result.current.canUndo, result.current.canRedo]).toEqual([test.capable, false]);
  expect(await readColumn()).toMatchObject({ name: heldName, numberDisplay: { decimals: 2 } });
  await act(() => result.current.undo());
  if (test.capable) {
    expect(await readColumn()).not.toHaveProperty("numberDisplay");
    expect((await readColumn()).name).toBe(heldName);
    await act(() => result.current.undo());
    expect((await readColumn()).name).toBe("Price");
    expect(result.current.canUndo).toBe(test.direction === "redo");
  } else {
    expect(await readColumn()).toMatchObject({ name: heldName, numberDisplay: { decimals: 2 } });
    expect((await base.describeTable(tableId)).table.name).toBe("New prices");
  }
});
