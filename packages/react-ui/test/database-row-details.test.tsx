// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, deferred, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

async function open(readOnly = false) {
  const bridge = createMemoryDatabaseBridge();
  const { tableId, nameColumnId } = await seed(bridge);
  const row = (await bridge.snapshotTable(tableId, {})).page.rows[0]!;
  render(<DatabaseTable bridge={bridge} tableId={tableId} readOnly={readOnly} />);
  const expand = () => document.querySelectorAll<HTMLButtonElement>('[data-slot="docblocks/database-row-expand"]');
  await waitFor(() => expect(expand()).toHaveLength(2));
  fireEvent.click(expand()[0]!);
  const dialog = within(screen.getByRole("dialog"));
  return { dialog, bridge, tableId, row, nameColumnId, expand };
}

it("marks only the hovered row, including its inline actions, from nested cell targets", async () => {
  const bridge = createMemoryDatabaseBridge();
  const { tableId } = await seed(bridge);
  await bridge.createColumn(tableId, { column: { name: "Notes", type: "text", position: 1, nullable: true } }, ctx());
  const { container } = render(<DatabaseTable bridge={bridge} tableId={tableId} />);
  const alice = await screen.findByText("Alice");
  const table = container.querySelector('[data-slot="docblocks/database-table"]')!;
  const rails = table.querySelectorAll('[data-slot="docblocks/database-row-menu"]');
  const expand = rails[0]!.querySelector('[data-slot="docblocks/database-row-expand"]')!;
  const menu = rails[0]!.querySelector('[data-slot="docblocks/database-row-menu-trigger"]')!;
  expect(expand.nextElementSibling).toBe(menu);
  expect(expand.classList.contains("absolute")).toBe(false);
  expect(menu.classList.contains("opacity-0")).toBe(true);
  const hovered = () => Array.from(table.querySelectorAll("[data-row-hover]"));
  expect(hovered()).toHaveLength(0);
  fireEvent.pointerOver(alice);
  expect(hovered()).toEqual([...table.querySelectorAll('[data-row="0"]'), rails[0]]);
  fireEvent.pointerOver(menu.querySelector("svg")!);
  expect(hovered()).toHaveLength(3);
  await act(async () => {
    await bridge.createColumn(tableId, { column: { name: "Extra", type: "text", position: 2, nullable: true } }, ctx());
  });
  await waitFor(() => expect(table.querySelectorAll('[data-row="0"]')).toHaveLength(3));
  expect(hovered()).toHaveLength(4);
  fireEvent.pointerOver(screen.getByText("Bob"));
  expect(hovered()).toEqual([...table.querySelectorAll('[data-row="1"]'), rails[1]]);
  fireEvent.pointerLeave(table);
  expect(hovered()).toHaveLength(0);
});

it("allows inspection without providing data actions to a read-only grid", async () => {
  const { dialog } = await open(true);
  expect(dialog.getByText("Alice")).toBeTruthy();
  expect(dialog.queryAllByRole("textbox")).toHaveLength(0);
  expect(dialog.queryAllByRole("button")).toHaveLength(1);
  expect(document.querySelector('[data-slot="docblocks/database-row-menu-trigger"]')).toBeNull();
});

it("retains a draft when a peer removes the row and surfaces the failed save", async () => {
  const { dialog, bridge, tableId, row, expand } = await open();
  fireEvent.click(dialog.getByRole("button", { name: /Name: Alice/ }));
  const input = dialog.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Draft" } });
  await act(async () => {
    await bridge.batchRows(tableId, { ops: [{ op: "delete", rowId: row.id }] }, ctx());
  });
  await waitFor(() => expect(expand()).toHaveLength(1));
  expect(dialog.getByDisplayValue("Draft")).toBe(input);
  fireEvent.blur(input);
  await dialog.findByRole("alert");
  expect(document.body.contains(input)).toBe(true);
});

it("flushes a correction blurred before the previous write rejects", async () => {
  const { dialog, bridge, tableId, nameColumnId, row } = await open();
  const { gate, release } = deferred();
  const writes = vi.spyOn(bridge, "batchRows").mockImplementationOnce(async () => {
    await gate;
    throw { code: "validation" };
  });
  fireEvent.click(dialog.getByRole("button", { name: /Name: Alice/ }));
  const input = dialog.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Invalid" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.change(input, { target: { value: "Corrected" } });
  fireEvent.blur(input);
  expect(writes).toHaveBeenCalledOnce();
  await act(async () => release());
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(2));
  for (const [, batch] of writes.mock.calls) expect(batch.ops[0]).toMatchObject({ expectedRevision: row.revision });
  expect((await bridge.snapshotTable(tableId, {})).page.rows[0]?.cells[nameColumnId]).toBe("Corrected");
  expect(dialog.queryByRole("alert")).toBeNull();
});

it("allows a corrected value after a rejected write without retrying the rejected draft", async () => {
  const { dialog, bridge, tableId, nameColumnId } = await open();
  const writes = vi.spyOn(bridge, "batchRows").mockRejectedValueOnce({ code: "validation" });
  fireEvent.click(dialog.getByRole("button", { name: /Name: Alice/ }));
  const input = dialog.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Invalid" } });
  fireEvent.blur(input);
  await dialog.findByRole("alert");
  fireEvent.blur(input);
  expect(writes).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { value: "Valid" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(dialog.queryByRole("alert")).toBeNull());
  expect(writes).toHaveBeenCalledTimes(2);
  expect((await bridge.snapshotTable(tableId, {})).page.rows[0]?.cells[nameColumnId]).toBe("Valid");
});
