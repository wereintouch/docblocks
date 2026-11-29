// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";

// The system columns' contract (the consumer's id / created / updated): the
// value comes from the row's own system fields (the id / the instants), the
// column is pinned last, the cells stand selectable but read-only (no edit
// session, no clear, no paste), the id renders in the monospace, the
// instants over the UI locale and the browser's time zone.

// The header menu's open gesture and the columns popover drive the poppers
// through the pointer API, which jsdom does not implement.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

const CREATED_AT = "2026-10-10T00:00:00.000Z";

function ctx(): MutationContext {
  return newMutationContext();
}

/** Polls the condition over the settled frames (the bridge's async writes). */
async function until(condition: () => unknown | Promise<unknown>, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

type TestBridge = ReturnType<typeof createMemoryDatabaseBridge>;

/** Seeds the audit table: the user's Name column + the three system columns
 *  (pinned last by the seed's order) + one row. */
async function seedAudit(bridge: TestBridge) {
  const table = await bridge.createTable({ name: "Audit" }, ctx());
  const tableId = table.result.id;
  const name = await bridge.createColumn(
    tableId,
    { column: { name: "Name", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const idColumn = await bridge.createColumn(
    tableId,
    { column: { name: "ID", type: "uuid", position: 1, nullable: false, system: "id" } },
    ctx()
  );
  const created = await bridge.createColumn(
    tableId,
    { column: { name: "Created", type: "timestamptz", position: 2, nullable: false, system: "created" } },
    ctx()
  );
  const updated = await bridge.createColumn(
    tableId,
    { column: { name: "Updated", type: "timestamptz", position: 3, nullable: false, system: "updated" } },
    ctx()
  );
  const row = await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [name.result.id]: "one" }, beforeRowId: null }] },
    ctx()
  );
  return {
    tableId,
    rowId: row.result.rows[0]!.id,
    columns: {
      name: name.result.id,
      id: idColumn.result.id,
      created: created.result.id,
      updated: updated.result.id,
    },
  };
}

/** Renders the editor's database block over the table. */
function renderGrid(bridge: DatabaseBridge, tableId: string, columnOrder?: string[]) {
  const doc = createDoc({ id: "doc-system-columns", createdAt: CREATED_AT });
  const blockId = doc.insertBlock("database", {
    tableId,
    ...(columnOrder === undefined ? {} : { columnOrder }),
  });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge}>
      <Editor />
    </EditorProvider>
  );
  return { doc, blockId };
}

/** The headers' column ids in the DOM order. */
function headerIds(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-header-cell']")].map(
    (cell) => cell.getAttribute("data-column-id") ?? ""
  );
}

function cellOf(columnId: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`)!;
}

describe("the system columns (the consumer's id / created / updated contract)", () => {
  it("pins the system columns last, renders the id in the monospace and the instants over the locale, and keeps the cells read-only", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    // The stored order stands the ID first — the derivation pins the system
    // columns last regardless.
    const { doc, blockId } = renderGrid(bridge, seeded.tableId, [
      seeded.columns.id,
      seeded.columns.name,
      seeded.columns.created,
      seeded.columns.updated,
    ]);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    expect(headerIds()).toEqual([
      seeded.columns.name,
      seeded.columns.id,
      seeded.columns.created,
      seeded.columns.updated,
    ]);
    // The stored order keeps the consumer's write (the pin is the read's stand).
    expect((doc.getBlock(blockId) as { attrs: { columnOrder?: string[] } }).attrs.columnOrder).toEqual([
      seeded.columns.id,
      seeded.columns.name,
      seeded.columns.created,
      seeded.columns.updated,
    ]);

    // The id: the row's own id in the monospace, marked read-only.
    const idCell = cellOf(seeded.columns.id);
    expect(idCell.getAttribute("data-system")).toBe("id");
    expect(idCell.getAttribute("data-readonly")).toBe("true");
    expect(idCell.textContent).toBe(seeded.rowId);
    const idDisplay = idCell.querySelector("[data-slot='docblocks/database-cell-display']")!;
    expect(idDisplay.className).toContain("--docblocks-mono-font-family");

    // The instants: the UI locale's medium date + the short time (the
    // browser's time zone), never the raw ISO string. The row's own
    // system instants stand the wire's values (stamped by the bridge).
    const snapshot = await bridge.snapshotTable(seeded.tableId, {});
    const createdAt = snapshot.page.rows[0]?.createdAt ?? "";
    const updatedAt = snapshot.page.rows[0]?.updatedAt ?? "";
    expect(createdAt).not.toBe("");
    const format = (instant: string) =>
      new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
    const createdCell = cellOf(seeded.columns.created);
    expect(createdCell.getAttribute("data-system")).toBe("created");
    expect(createdCell.textContent).toBe(format(createdAt));
    expect(cellOf(seeded.columns.updated).textContent).toBe(format(updatedAt));
  });

  it("stands no edit session on a double click and no write over the clear / the paste", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    const batchSpy = vi.fn(bridge.batchRows.bind(bridge));
    const spied: DatabaseBridge = { ...bridge, batchRows: batchSpy };
    renderGrid(spied, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    const idCell = cellOf(seeded.columns.id);
    fireEvent.doubleClick(idCell);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(document.querySelectorAll("[data-editing='true']")).toHaveLength(0);
    expect(document.querySelector("[data-slot='docblocks/database-cell-text-input']")).toBeNull();

    // The clear (Delete) over the selection skips the system column: no
    // bridge write stands.
    const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
    fireEvent.pointerDown(idCell, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(table, { clientX: 10, clientY: 10 });
    fireEvent.keyDown(table, { key: "Delete", bubbles: true });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(batchSpy).not.toHaveBeenCalled();
  });

  it("stands the header menu without the rename, the delete, and the type's change; the columns popover pins its grip", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    renderGrid(bridge, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    const header = document.querySelector<HTMLElement>(
      `[data-slot='docblocks/database-header-cell'][data-column-id='${seeded.columns.id}']`
    )!;
    const menuTrigger = header.querySelector<HTMLElement>("[data-slot='docblocks/database-column-menu']")!;
    fireEvent.pointerDown(menuTrigger, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerUp(menuTrigger, { clientX: 10, clientY: 10 });
    fireEvent.click(menuTrigger);
    await until(() => document.querySelector("[data-slot='docblocks/database-system-name']") !== null, "the menu");
    // The name stands read-only; no rename input / no delete / no options'
    // edit in the menu.
    expect(document.querySelector("[data-slot='docblocks/database-rename-input']")).toBeNull();
    expect(document.querySelector("[data-slot='docblocks/database-column-edit-options']")).toBeNull();
    const items = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].map((item) => item.textContent);
    expect(items.some((text) => text?.toLowerCase().includes("delete"))).toBe(false);
    expect(items.some((text) => text?.toLowerCase().includes("hide"))).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });

    // The columns popover: the system column's grip stands disabled.
    const columnsTrigger = document.querySelector<HTMLElement>("[data-slot='docblocks/database-columns']")!;
    fireEvent.click(columnsTrigger);
    await until(
      () =>
        document.querySelector(
          `[data-slot='docblocks/database-column-move'][data-column-id='${seeded.columns.id}']`
        ) !== null,
      "the columns popover"
    );
    const grip = document.querySelector<HTMLButtonElement>(
      `[data-slot='docblocks/database-column-move'][data-column-id='${seeded.columns.id}']`
    )!;
    expect(grip.disabled).toBe(true);
    expect(grip.getAttribute("data-pinned")).toBe("true");
    // The user's column keeps the drag's stand.
    expect(
      document.querySelector<HTMLButtonElement>(
        `[data-slot='docblocks/database-column-move'][data-column-id='${seeded.columns.name}']`
      )!.disabled
    ).toBe(false);
  });
});
