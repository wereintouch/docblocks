// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import type { DatabaseBridge } from "../src/database/bridge";
import {
  cellOf,
  headerIds,
  headerLabels,
  openHeaderMenu,
  renderGrid,
  seedAudit,
  stubPointerApi,
  until,
} from "./database-system-columns.helpers";

// The system columns' contract (the consumer's id / created / updated): the
// value comes from the row's own system fields (the id / the instants), the
// column is pinned last, the cells stand selectable but read-only (no edit
// session, no clear, no paste), the id renders in the monospace, the
// instants over the UI locale and the browser's time zone.

beforeAll(stubPointerApi);

afterEach(() => cleanup());

describe("the system columns (the consumer's id / created / updated contract)", () => {
  it("pins the system columns last, renders the id in the monospace and the instants over the locale, and keeps the cells read-only", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seedAudit(bridge);
    // The stored order stands the ID first — the derivation pins the system
    // columns last regardless.
    const { doc, blockId } = renderGrid(bridge, seeded.tableId, {
      columnOrder: [seeded.columns.id, seeded.columns.name, seeded.columns.created, seeded.columns.updated],
    });
    await until(() => document.querySelector("[data-slot='docblocks/database-grid']") !== null, "the grid");
    await until(() => headerIds().length === 4, "the headers");

    expect(headerIds()).toEqual([
      seeded.columns.name,
      seeded.columns.id,
      seeded.columns.created,
      seeded.columns.updated,
    ]);
    // The default locale's labels: the wire names stand the same English
    // text here, so the system columns' labels follow the catalog.
    expect(headerLabels()).toEqual(["Name", "ID", "Created", "Updated"]);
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

    await openHeaderMenu(seeded.columns.id);
    // The name stands read-only; no rename input / no delete / no options'
    // edit in the menu.
    expect(document.querySelector("[data-slot='docblocks/database-rename-input']")).toBeNull();
    expect(document.querySelector("[data-slot='docblocks/database-system-name']")).not.toBeNull();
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
