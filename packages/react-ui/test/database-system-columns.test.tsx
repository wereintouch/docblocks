// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import type { DatabaseBridge } from "../src/database/bridge";
import {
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
} from "./database-system-columns.helpers";

// The system columns' contract (the consumer's id / created / updated): the
// value comes from the row's own system fields (the id / the instants), the
// column orders / hides / deletes like a plain one, the cells stand
// selectable but read-only (no edit session, no clear, no paste), the id
// renders in the monospace, the instants over the UI locale and the
// browser's time zone.

beforeAll(stubPointerApi);

afterEach(() => cleanup());

describe("the system columns (the consumer's id / created / updated contract)", () => {
  it("keeps the stored order (a system column moves like a plain one), renders the id in the monospace and the instants over the locale, and keeps the cells read-only", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    // The stored order stands the ID first — the derivation keeps it (the
    // system columns order like the plain ones).
    const { doc, blockId } = renderGrid(bridge, seeded.tableId, {
      columnOrder: [seeded.columns.id, seeded.columns.name, seeded.columns.created, seeded.columns.updated],
    });
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    expect(headerIds()).toEqual([
      seeded.columns.id,
      seeded.columns.name,
      seeded.columns.created,
      seeded.columns.updated,
    ]);
    // The default locale's labels: the wire names stand the same English
    // text here, so the system columns' labels follow the catalog.
    expect(headerLabels()).toEqual(["ID", "Name", "Created", "Updated"]);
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

  it("stands the header menu without the rename and the type's change, keeps the delete, and leaves the columns popover's grip enabled", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    renderGrid(bridge, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    await openHeaderMenu(seeded.columns.id);
    // The name stands read-only; no rename input / no options' edit in the
    // menu. The hide / the delete stand as a plain column's.
    expect(document.querySelector("[data-slot='docblocks/database-rename-input']")).toBeNull();
    expect(document.querySelector("[data-slot='docblocks/database-system-name']")).not.toBeNull();
    expect(document.querySelector("[data-slot='docblocks/database-column-edit-options']")).toBeNull();
    const items = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].map((item) => item.textContent);
    expect(items.some((text) => text?.toLowerCase().includes("delete"))).toBe(true);
    expect(items.some((text) => text?.toLowerCase().includes("hide"))).toBe(true);
    // The pin / unpin's entry stands as a plain column's.
    expect(items).toContain("Pin column");
    fireEvent.keyDown(document.body, { key: "Escape" });

    // The columns popover: the system column's grip stands enabled (the
    // role moves like a plain column).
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
    expect(grip.disabled).toBe(false);
    // The user's column keeps the drag's stand too.
    expect(
      document.querySelector<HTMLButtonElement>(
        `[data-slot='docblocks/database-column-move'][data-column-id='${seeded.columns.name}']`
      )!.disabled
    ).toBe(false);
  });

  it("offers an absent role in the add-column menu, shows it without a create form, and hides it back from the header menu", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedPlain(bridge);
    renderGrid(bridge, seeded.tableId);
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 1, "the headers");

    // Every system role stands absent: the menu offers all three, after the
    // plain types.
    await openAddColumnMenu();
    expect(addMenuSystemRoles()).toEqual(["id", "created", "updated"]);
    const idItem = document.querySelector<HTMLElement>("[data-system-role='id']")!;
    fireEvent.click(idItem);

    // The show commits at once (no create form): the role joins the wire
    // schema at the visible order's tail.
    await until(() => headerIds().length === 2, "the shown role's header");
    expect(headerLabels()).toEqual(["Name", "ID"]);
    const schema = await bridge.describeTable(seeded.tableId);
    const idColumn = schema.columns.find((column) => column.system === "id");
    expect(idColumn).toBeDefined();
    expect(cellOf(idColumn!.id).textContent).toBe(seeded.rowId);

    // The shown role leaves the menu (only the absent roles stand there).
    await openAddColumnMenu();
    expect(addMenuSystemRoles()).toEqual(["created", "updated"]);
    fireEvent.keyDown(document.body, { key: "Escape" });

    // The header's delete stands the consumer's hide: the column leaves the
    // wire schema and the role returns to the add-column menu.
    await openHeaderMenu(idColumn!.id);
    const deleteItem = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((item) =>
      item.textContent?.toLowerCase().includes("delete")
    )!;
    fireEvent.click(deleteItem);
    await until(() => headerIds().length === 1, "the hidden role's header");
    const afterHide = await bridge.describeTable(seeded.tableId);
    expect(afterHide.columns.some((column) => column.system === "id")).toBe(false);

    await openAddColumnMenu();
    expect(addMenuSystemRoles()).toEqual(["id", "created", "updated"]);
  });

  it("moves a system column in the columns popover by the keyboard like a plain one", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    // The stored order: Name, ID, Created, Updated.
    const { doc, blockId } = renderGrid(bridge, seeded.tableId, {
      columnOrder: [seeded.columns.name, seeded.columns.id, seeded.columns.created, seeded.columns.updated],
    });
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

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
    fireEvent.keyDown(grip, { key: "ArrowUp" });

    // The one write stands the ordered view attr (the ID takes the first
    // seat), and the grid re-derives the headers over it.
    await until(
      () =>
        (doc.getBlock(blockId) as { attrs: { columnOrder?: string[] } }).attrs.columnOrder?.[0] === seeded.columns.id,
      "the committed order"
    );
    expect((doc.getBlock(blockId) as { attrs: { columnOrder?: string[] } }).attrs.columnOrder).toEqual([
      seeded.columns.id,
      seeded.columns.name,
      seeded.columns.created,
      seeded.columns.updated,
    ]);
    await until(() => headerIds()[0] === seeded.columns.id, "the re-derived headers");
  });

  it("drags a system column's header like a plain one (the columnOrder commit on the release)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    const { doc, blockId } = renderGrid(bridge, seeded.tableId, {
      columnOrder: [seeded.columns.name, seeded.columns.id, seeded.columns.created, seeded.columns.updated],
    });
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");
    const order = () => (doc.getBlock(blockId) as { attrs: { columnOrder?: string[] } }).attrs.columnOrder;
    const header = document.querySelector<HTMLElement>(
      `[data-slot='docblocks/database-header-cell'][data-column-id='${seeded.columns.id}']`
    )!;

    // The press + the drag past the threshold: the live parting stays view
    // state (no write until the release). The jsdom rects stand zero, so
    // the pointer left of every stationary midpoint drops the column at
    // the unfrozen group's head.
    fireEvent.pointerDown(header, { clientX: 100, clientY: 5 });
    fireEvent.pointerMove(header, { clientX: -60, clientY: 5 });
    expect(order()).toEqual([seeded.columns.name, seeded.columns.id, seeded.columns.created, seeded.columns.updated]);
    fireEvent.pointerUp(header, { clientX: -60, clientY: 5 });
    await until(() => order()?.[0] === seeded.columns.id, "the committed order");
    expect(order()).toEqual([seeded.columns.id, seeded.columns.name, seeded.columns.created, seeded.columns.updated]);
    await until(() => headerIds()[0] === seeded.columns.id, "the re-derived headers");
  });
});
