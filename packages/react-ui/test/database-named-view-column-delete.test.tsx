// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, deferred, seed } from "./database-stream-recovery.helpers";

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const GRANTS = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };
const slot = (key: string) => document.querySelector<HTMLInputElement>(`[data-slot="docblocks/database-${key}"]`);

Element.prototype.scrollIntoView = vi.fn();
afterEach(cleanup);

async function setup() {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seed(bridge);
  const { result: column } = await bridge.createColumn(
    tableId,
    { column: { name: "Notes", type: "text", position: 1, nullable: true } },
    ctx()
  );
  const exact = await bridge.openProjection!(OFFER);
  const views = exact.extensions!.views!;
  const { common } = await views.listViews(tableId);
  const mine = await views.createView(
    tableId,
    {
      name: "By notes",
      config: {
        ...common.config,
        sort: [{ fieldId: column.id, direction: "desc", nulls: "first" }],
        grid: { columnOrder: [nameColumnId, column.id], columnWidths: [130, 180] },
        board: { ...common.config.board, titleColumnId: column.id, fieldIds: [column.id, nameColumnId] },
      },
    },
    ctx()
  );
  await views.setLastView(tableId, mine.id, ctx());
  const load = exact.snapshotTable;
  const snapshot = vi.spyOn(exact, "snapshotTable");
  render(<DatabaseTable bridge={exact} projection={OFFER} tableId={tableId} grants={GRANTS} />);
  await screen.findByText("Alice");
  await waitFor(() => expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toEqual(mine.config.sort));
  const trigger = () =>
    document.querySelector<HTMLElement>(`[data-column-id="${column.id}"] [data-slot="docblocks/database-column-menu"]`);
  const remove = async () => {
    fireEvent.keyDown(trigger()!, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete column" }));
  };
  const select = async (name = common.name) => {
    fireEvent.keyDown(slot("view-select")!, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name }));
    await waitFor(() => expect(slot("view-name")?.value).toBe(name));
    await waitFor(() => expect(slot("view-name")?.disabled).toBe(false));
  };
  return { exact, tableId, views, nameColumnId, trigger, remove, snapshot, load, mine, select };
}

it.each([false, true])("prunes deleted fields without changing the draft's dirty state (dirty: %s)", async (dirty) => {
  const { tableId, views, nameColumnId, trigger, remove, snapshot } = await setup();
  if (dirty) fireEvent.change(slot("view-name")!, { target: { value: "Renamed" } });
  const save = vi.spyOn(views, "saveView");
  await remove();
  await waitFor(() => expect(trigger()).toBeNull());
  expect(slot("view-dirty") !== null).toBe(dirty);
  expect(slot("view-save")?.disabled).toBe(!dirty);
  expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
  if (dirty) {
    fireEvent.click(slot("view-save")!);
    await waitFor(() => expect(slot("view-dirty")).toBeNull());
  } else {
    fireEvent.click(slot("view-copy")!);
    fireEvent.submit(slot("view-copy-form")!);
    await waitFor(async () => expect((await views.listViews(tableId)).personal).toHaveLength(2));
  }
  const saved = (await views.listViews(tableId)).personal.at(-1)!;
  if (dirty) expect(saved.name).toBe("Renamed");
  expect(saved.config.sort).toEqual([]);
  expect(saved.config.grid.columnOrder).toEqual([nameColumnId]);
  expect(saved.config.grid.columnWidths).toEqual([130]);
  expect(saved.config.board).toMatchObject({ titleColumnId: null, fieldIds: [nameColumnId] });
});

it("waits for the schema before copying a view with board fields", async () => {
  const { exact, remove, tableId, views, nameColumnId, snapshot, load } = await setup();
  const { gate, release } = deferred();
  snapshot.mockImplementation(async (...args) => {
    const result = await load(...args);
    if (result.columns.length === 1) await gate;
    return result;
  });
  const deletion = vi.spyOn(exact, "deleteColumn");
  await remove();
  await waitFor(() => expect(deletion).toHaveBeenCalledOnce());
  await act(async () => {
    await deletion.mock.results[0]!.value;
  });
  expect(slot("view-copy")?.disabled).toBe(true);
  fireEvent.keyDown(slot("column-menu")!, { key: "Enter" });
  const item = await screen.findByRole("menuitem", { name: "Delete column" });
  expect(item.getAttribute("aria-disabled")).toBe("true");
  await act(async () => release());
  await waitFor(() => expect(slot("view-copy")?.disabled).toBe(false));
  expect(item.getAttribute("aria-disabled")).not.toBe("true");
  fireEvent.keyDown(item, { key: "Escape" });
  fireEvent.click(slot("view-copy")!);
  fireEvent.submit(slot("view-copy-form")!);
  await waitFor(async () => expect((await views.listViews(tableId)).personal).toHaveLength(2));
  const copy = (await views.listViews(tableId)).personal[1]!;
  expect(copy.config.board).toMatchObject({ titleColumnId: null, fieldIds: [nameColumnId] });
});

it("keeps the common view clean after deleting a column", async () => {
  const { trigger, remove, select } = await setup();
  await select();
  await remove();
  await waitFor(() => expect(trigger()).toBeNull());
  expect(slot("view-dirty")).toBeNull();
  expect(slot("view-save")?.disabled).toBe(true);
});

async function pendingDelete() {
  const { exact, remove, snapshot, select, mine, views, tableId } = await setup();
  const { gate, release } = deferred();
  const deletion = vi.spyOn(exact, "deleteColumn").mockImplementationOnce(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  await remove();
  await waitFor(() => expect(deletion).toHaveBeenCalledOnce());
  expect(slot("view-dirty")).toBeNull();
  const reject = async () => {
    await act(async () => release());
    await screen.findByText("Cannot delete");
  };
  return { snapshot, select, mine, reject, views, tableId };
}

it("does not roll a failed deletion back into a different view", async () => {
  const { snapshot, select, reject } = await pendingDelete();
  await select();
  await reject();
  expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toBeUndefined();
  expect(slot("view-dirty")).toBeNull();
});

it("prevents overlapping column removals until the previous repair settles", async () => {
  const { reject } = await pendingDelete();
  fireEvent.keyDown(slot("column-menu")!, { key: "Enter" });
  const item = await screen.findByRole("menuitem", { name: "Delete column" });
  expect(item.getAttribute("aria-disabled")).toBe("true");
  await reject();
  expect(item.getAttribute("aria-disabled")).not.toBe("true");
});

it("restores a failed prune without losing a rename made while deletion was pending", async () => {
  const { snapshot, mine, reject, views, tableId, select } = await pendingDelete();
  fireEvent.change(slot("view-name")!, { target: { value: "Renamed" } });
  expect(slot("view-save")?.disabled).toBe(true);
  expect(slot("view-copy")?.disabled).toBe(true);
  await reject();
  expect(slot("view-save")?.disabled).toBe(false);
  expect(slot("view-copy")?.disabled).toBe(false);
  await waitFor(() => expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toEqual(mine.config.sort));
  expect(slot("view-name")?.value).toBe("Renamed");
  expect(slot("view-dirty")).not.toBeNull();
  fireEvent.click(slot("view-save")!);
  await waitFor(() => expect(slot("view-dirty")).toBeNull());
  const saved = (await views.listViews(tableId)).personal[0]!;
  expect(saved.name).toBe("Renamed");
  expect(saved.config.sort).toEqual(mine.config.sort);
  await select();
  await waitFor(() => expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toBeUndefined());
  await select(saved.name);
  await waitFor(() => expect(snapshot.mock.calls.at(-1)?.[1]?.sort).toEqual(mine.config.sort));
});
