// The system columns' test fixtures (the consumer's id / created / updated
// contract): the seeded audit table (the user's Name column + the three
// system columns + one row), the grid's renderer over the optional locale /
// stored order, and the header / cell readers. The poppers drive the pointer
// API, which jsdom does not implement — `stubPointerApi` stands the stubs.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { fireEvent, render } from "@testing-library/react";
import { vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, DatabaseTableGrants, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import { DocblocksI18nProvider } from "../src/i18n";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

/** The jsdom's missing pointer / scroll API (the popper's open gesture). */
function stubPointerApi(): void {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
}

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

/** Seeds the audit table: the user's Name column + the three system
 *  columns + one row. */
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

/** Seeds a plain table: one user column + one row (the system roles stand
 *  absent — the add-column menu's show entries target them). */
async function seedPlain(bridge: TestBridge) {
  const table = await bridge.createTable({ name: "Plain" }, ctx());
  const tableId = table.result.id;
  const name = await bridge.createColumn(
    tableId,
    { column: { name: "Name", type: "text", position: 0, nullable: true } },
    ctx()
  );
  const row = await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [name.result.id]: "one" }, beforeRowId: null }] },
    ctx()
  );
  return { tableId, rowId: row.result.rows[0]!.id, nameColumnId: name.result.id };
}

/** Renders the editor's database block over the table (the optional
 *  overrides stand the stored order and the UI locale). */
function renderGrid(
  bridge: DatabaseBridge,
  tableId: string,
  options: { columnOrder?: string[]; locale?: "en" | "ru"; grants?: DatabaseTableGrants } = {}
) {
  const doc = createDoc({ id: "doc-system-columns", createdAt: CREATED_AT });
  const blockId = doc.insertBlock("database", {
    tableId,
    ...(options.columnOrder === undefined ? {} : { columnOrder: options.columnOrder }),
  });
  const databaseTableGrants = options.grants === undefined ? undefined : () => options.grants;
  const editor = (
    <EditorProvider doc={doc} databaseBridge={bridge} databaseTableGrants={databaseTableGrants}>
      <Editor />
    </EditorProvider>
  );
  render(
    options.locale === undefined ? (
      editor
    ) : (
      <DocblocksI18nProvider locale={options.locale}>{editor}</DocblocksI18nProvider>
    )
  );
  return { doc, blockId };
}

/** The headers' column ids in the DOM order. */
function headerIds(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-header-cell']")].map(
    (cell) => cell.getAttribute("data-column-id") ?? ""
  );
}

/** The headers' display labels in the DOM order. */
function headerLabels(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-header-name']")].map(
    (name) => name.textContent ?? ""
  );
}

function cellOf(columnId: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`)!;
}

/** Opens the column's header menu (the popper's press + the menu's mount). */
async function openHeaderMenu(columnId: string): Promise<void> {
  const trigger = document.querySelector<HTMLElement>(
    `[data-slot='docblocks/database-header-cell'][data-column-id='${columnId}'] [data-slot='docblocks/database-column-menu']`
  )!;
  fireEvent.pointerDown(trigger, { clientX: 10, clientY: 10, button: 0 });
  fireEvent.pointerUp(trigger, { clientX: 10, clientY: 10 });
  fireEvent.click(trigger);
  await until(() => document.querySelector("[role='menuitem']") !== null, "the menu");
}

/** Opens the add-column type menu (the popper's press + the menu's mount). */
async function openAddColumnMenu(): Promise<void> {
  const trigger = document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-column-trigger']")!;
  fireEvent.pointerDown(trigger, { clientX: 10, clientY: 10, button: 0 });
  fireEvent.pointerUp(trigger, { clientX: 10, clientY: 10 });
  fireEvent.click(trigger);
  await until(() => document.querySelector("[data-column-entry]") !== null, "the add-column menu");
}

/** The system roles the add-column menu offers (the wire roles the schema
 *  does not carry), in the menu's order. */
function addMenuSystemRoles(): string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-system-role]")].map(
    (item) => item.getAttribute("data-system-role") ?? ""
  );
}

export {
  CREATED_AT,
  addMenuSystemRoles,
  cellOf,
  headerIds,
  headerLabels,
  openAddColumnMenu,
  openHeaderMenu,
  renderGrid,
  seedAudit,
  seedPlain,
  stubPointerApi,
  until,
};
export type { TestBridge };
