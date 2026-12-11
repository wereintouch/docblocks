// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import {
  deferred,
  holdColumnReceipt,
  legacyBridge,
  mountGrid,
  seedSettings,
} from "./database-column-settings-history-legacy.helpers";

afterEach(cleanup);

it.each(["first attempt", "CAS retry"])("blocks undo and redo before the irreversible %s receipt", async (path) => {
  const { base, tableId, columnId, readColumn, peerPatch } = await seedSettings({ decimals: 0 });
  const source = legacyBridge(base);
  let attempts = 0;
  const held = holdColumnReceipt(
    {
      ...source,
      async updateColumn(...args) {
        if (args[2].numberDisplay?.decimals === 2 && ++attempts === 1 && path === "CAS retry") {
          await peerPatch({ clear: ["numberDisplay"] });
        }
        return source.updateColumn(...args);
      },
    },
    (patch) => patch.numberDisplay?.decimals === 2
  );
  const result = await mountGrid(held.bridge, tableId);
  await act(() => result.current.updateColumn(columnId, { decimals: 1 }));
  await act(() => result.current.renameTable("New prices"));
  await act(() => result.current.undo());
  if (path === "first attempt") {
    await act(() => peerPatch({ clear: ["numberDisplay"] }));
    await waitFor(() => expect(result.current.table?.columns[0]?.decimals).toBeUndefined());
  }
  expect([result.current.canUndo, result.current.canRedo]).toEqual([true, true]);
  const { undo, redo } = result.current;

  let pending!: Promise<void>;
  await act(async () => {
    pending = result.current.updateColumn(columnId, { decimals: 2 });
    await held.committed;
  });
  try {
    expect(attempts).toBe(path === "CAS retry" ? 2 : 1);
    const committed = await readColumn();
    expect(committed.numberDisplay).toEqual({ decimals: 2 });
    await act(undo);
    expect(await readColumn()).toEqual(committed);
    await act(redo);
    expect((await base.describeTable(tableId)).table.name).toBe("Prices");
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
  } finally {
    await act(async () => {
      held.release();
      await pending;
    });
  }
  expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
});

it("keeps history blocked until both overlapping irreversible writes fail", async () => {
  const { base, tableId, columnId, otherId, readColumn } = await seedSettings({ decimals: 0 });
  const source = legacyBridge(base);
  const operators = { started: deferred(), reject: deferred() };
  const reference = { started: deferred(), reject: deferred() };
  const bridge: DatabaseBridge = {
    ...source,
    async updateColumn(...args) {
      const held = args[2].operators !== undefined ? operators : args[2].reference !== undefined ? reference : null;
      if (held === null) return source.updateColumn(...args);
      held.started.release();
      await held.reject.promise;
      throw new BridgeError("validation", "Settings rejected");
    },
  };
  const result = await mountGrid(bridge, tableId);
  await act(() => result.current.updateColumn(columnId, { decimals: 1 }));
  await act(() => result.current.renameTable("New prices"));
  await act(() => result.current.undo());

  let first!: Promise<void>;
  let second!: Promise<void>;
  await act(async () => {
    first = result.current.updateColumn(columnId, { operators: ["is"] });
    second = result.current.updateColumn(columnId, { refKind: "row", refTableId: otherId });
    await Promise.all([operators.started.promise, reference.started.promise]);
  });
  try {
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
    await act(async () => {
      operators.reject.release();
      await expect(first).rejects.toMatchObject({ code: "validation" });
    });
    expect([result.current.canUndo, result.current.canRedo]).toEqual([false, false]);
    await act(() => result.current.undo());
    expect((await readColumn()).numberDisplay).toEqual({ decimals: 1 });
  } finally {
    await act(async () => {
      operators.reject.release();
      reference.reject.release();
      await Promise.all([first, second].map((write) => expect(write).rejects.toMatchObject({ code: "validation" })));
    });
  }
  expect([result.current.canUndo, result.current.canRedo]).toEqual([true, true]);
  await act(() => result.current.redo());
  expect((await base.describeTable(tableId)).table.name).toBe("New prices");
  await act(() => result.current.undo());
  await act(() => result.current.undo());
  expect((await readColumn()).numberDisplay).toEqual({ decimals: 0 });
});

it("keeps a relinked grid independent of a late irreversible receipt", async () => {
  const { base, tableId, columnId, otherId } = await seedSettings();
  const held = holdColumnReceipt(legacyBridge(base), (patch) => patch.numberDisplay?.decimals === 2);
  const { result, rerender } = renderHook((id) => useDatabaseTable(held.bridge, id), { initialProps: tableId });
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  let pending!: Promise<void>;
  await act(async () => {
    pending = result.current.updateColumn(columnId, { decimals: 2 });
    await held.committed;
  });
  try {
    rerender(otherId);
    await waitFor(() => expect(result.current.table?.name).toBe("Other prices"));
    await act(() => result.current.renameTable("Relinked prices"));
    expect(result.current.canUndo).toBe(true);
    await act(() => result.current.undo());
    expect((await base.describeTable(otherId)).table.name).toBe("Other prices");
    expect(result.current.canRedo).toBe(true);
  } finally {
    await act(async () => {
      held.release();
      await pending;
    });
  }
  expect(result.current.canRedo).toBe(true);
  await act(() => result.current.redo());
  expect((await base.describeTable(otherId)).table.name).toBe("Relinked prices");
});
