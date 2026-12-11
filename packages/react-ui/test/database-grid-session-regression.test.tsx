// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";
import type { DatabaseBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import { BridgeError } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import { deferred } from "./database-stream-recovery.helpers";
import { cellOf, openHeaderMenu, stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);

async function seed(bridge: ReturnType<typeof createMemoryDatabaseBridge>, name: string) {
  const table = (await bridge.createTable({ name }, newMutationContext())).result;
  const column = (
    await bridge.createColumn(
      table.id,
      {
        column: { name: "Value", type: "text", position: 0, nullable: true },
      },
      newMutationContext()
    )
  ).result;
  await bridge.batchRows(
    table.id,
    {
      ops: [{ op: "create", row: { [column.id]: name }, beforeRowId: null }],
    },
    newMutationContext()
  );
  return { table, column };
}

it("does not carry a pointer selection to a newly linked standalone table", async () => {
  const bridge = createMemoryDatabaseBridge();
  const a = await seed(bridge, "first");
  const b = await seed(bridge, "second");
  const before = await Promise.all([bridge.snapshotTable(a.table.id, {}), bridge.snapshotTable(b.table.id, {})]);
  const batch = vi.spyOn(bridge, "batchRows");
  const rendered = render(<DatabaseTable bridge={bridge} tableId={a.table.id} />);
  await waitFor(() => expect(cellOf(a.column.id)?.textContent).toBe("first"));
  fireEvent.pointerDown(cellOf(a.column.id), { button: 0 });
  fireEvent.pointerUp(window);
  expect(cellOf(a.column.id).getAttribute("data-selected")).toBe("true");
  rendered.rerender(<DatabaseTable bridge={bridge} tableId={b.table.id} />);
  await waitFor(() => expect(cellOf(b.column.id)?.textContent).toBe("second"));
  const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
  table.focus();
  fireEvent.keyDown(table, { key: "Delete", bubbles: true });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(batch).not.toHaveBeenCalled();
  expect(await Promise.all([bridge.snapshotTable(a.table.id, {}), bridge.snapshotTable(b.table.id, {})])).toEqual(
    before
  );
  expect(document.querySelector<HTMLButtonElement>("[data-slot='docblocks/database-undo']")?.disabled).toBe(true);
  fireEvent.pointerDown(cellOf(b.column.id), { button: 0 });
  fireEvent.pointerUp(window);
  fireEvent.keyDown(table, { key: "Delete", bubbles: true });
  await waitFor(() => expect(batch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(cellOf(b.column.id)?.textContent).toBe(""));
});

it("defers a failed delete rollback while read-only until the same grid is editable", async () => {
  const bridge = createMemoryDatabaseBridge();
  const a = await seed(bridge, "first");
  const { gate, release } = deferred();
  const remove = vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  const changed = vi.fn();
  const view = { columnOrder: [a.column.id], columnWidths: [220] };
  const rendered = render(<DatabaseTable bridge={bridge} tableId={a.table.id} view={view} onViewChange={changed} />);
  await waitFor(() => expect(cellOf(a.column.id)?.textContent).toBe("first"));
  await openHeaderMenu(a.column.id);
  fireEvent.click(document.querySelector("[data-destructive]")!);
  await waitFor(() => expect(remove).toHaveBeenCalled());
  rendered.rerender(<DatabaseTable bridge={bridge} tableId={a.table.id} view={view} onViewChange={changed} readOnly />);
  changed.mockClear();
  await act(async () => {
    release();
    await gate;
  });
  expect(changed).not.toHaveBeenCalled();
  rendered.rerender(<DatabaseTable bridge={bridge} tableId={a.table.id} view={view} onViewChange={changed} />);
  await waitFor(() =>
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ columnOrder: [a.column.id], columnWidths: [220] }))
  );
});

it("preserves a conflicting field changed during view mode while restoring unchanged fields", async () => {
  const bridge = createMemoryDatabaseBridge();
  const a = await seed(bridge, "first");
  const doc = createDoc({ id: "deferred-conflict", createdAt: "2026-01-01T00:00:00.000Z" });
  const original = {
    logic: "and" as const,
    conditions: [{ columnId: a.column.id, op: "is" as const, value: "first" }],
  };
  const blockId = doc.insertBlock("database", { tableId: a.table.id, filter: original, columnOrder: [a.column.id] });
  const { gate, release } = deferred();
  const remove = vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  const editor = (mode: "edit" | "view") => (
    <EditorProvider doc={doc} databaseBridge={bridge} mode={mode}>
      <Editor />
    </EditorProvider>
  );
  const rendered = render(editor("edit"));
  await waitFor(() => expect(cellOf(a.column.id)?.textContent).toBe("first"));
  await openHeaderMenu(a.column.id);
  fireEvent.click(document.querySelector("[data-destructive]")!);
  await waitFor(() => expect(remove).toHaveBeenCalled());
  rendered.rerender(editor("view"));
  const newer = { logic: "or" as const, conditions: [{ columnId: a.column.id, op: "is" as const, value: "new" }] };
  await act(async () => doc.updateBlock(blockId, { filter: newer }));
  const changes = vi.fn();
  const unsubscribe = doc.onChange(changes);
  await act(async () => {
    release();
    await gate;
  });
  expect(changes).not.toHaveBeenCalled();
  rendered.rerender(editor("edit"));
  await waitFor(() => expect((doc.getBlock(blockId) as DatabaseBlock).attrs.columnOrder).toEqual([a.column.id]));
  expect((doc.getBlock(blockId) as DatabaseBlock).attrs.filter).toEqual(newer);
  unsubscribe();
});

it.each(["relink", "unmount"])("discards a deferred rollback on %s", async (end) => {
  const bridge = createMemoryDatabaseBridge();
  const a = await seed(bridge, "first");
  const b = await seed(bridge, "second");
  const { gate, release } = deferred();
  const remove = vi.spyOn(bridge, "deleteColumn").mockImplementation(async () => {
    await gate;
    throw new BridgeError("validation", "Cannot delete");
  });
  const changed = vi.fn();
  const view = { columnOrder: [a.column.id], columnWidths: [220] };
  const rendered = render(<DatabaseTable bridge={bridge} tableId={a.table.id} view={view} onViewChange={changed} />);
  await waitFor(() => expect(cellOf(a.column.id)?.textContent).toBe("first"));
  await openHeaderMenu(a.column.id);
  fireEvent.click(document.querySelector("[data-destructive]")!);
  await waitFor(() => expect(remove).toHaveBeenCalled());
  rendered.rerender(<DatabaseTable bridge={bridge} tableId={a.table.id} view={view} onViewChange={changed} readOnly />);
  changed.mockClear();
  await act(async () => {
    release();
    await gate;
  });
  expect(changed).not.toHaveBeenCalled();
  if (end === "unmount") rendered.unmount();
  else {
    rendered.rerender(<DatabaseTable bridge={bridge} tableId={b.table.id} onViewChange={changed} />);
    await waitFor(() => expect(cellOf(b.column.id)?.textContent).toBe("second"));
  }
  expect(changed).not.toHaveBeenCalled();
});
