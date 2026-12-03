// @vitest-environment jsdom
// The frozen columns' grid stand: the sticky left cell (the opaque
// background), the two-list manager (frozen / unfrozen), and the pin
// action's commit (one view-attr write).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { openHeaderMenu } from "./database-system-columns.helpers";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => cleanup());

function ctx(): MutationContext {
  return newMutationContext();
}

async function settleGrid() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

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

async function seedTable(bridge: DatabaseBridge): Promise<{ tableId: string; text: string; count: string }> {
  const tableId = (await bridge.createTable({ name: "Tasks" }, ctx())).result.id;
  const text = (
    await bridge.createColumn(tableId, { column: { name: "Title", type: "text", position: 0, nullable: false } }, ctx())
  ).result.id;
  const count = (
    await bridge.createColumn(
      tableId,
      { column: { name: "Count", type: "integer", position: 1, nullable: false } },
      ctx()
    )
  ).result.id;
  await bridge.batchRows(
    tableId,
    { ops: [{ op: "create", row: { [text]: "Hello", [count]: 42 }, beforeRowId: null }] },
    ctx()
  );
  return { tableId, text, count };
}

describe("the frozen columns' grid stand", () => {
  it("the frozen cell stands sticky with the opaque card background", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text } = await seedTable(bridge);

    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ frozenColumns: [text] }} />);
    for (let i = 0; i < 4; i++) await settleGrid();

    const cell = document.querySelector(`[data-slot='docblocks/database-cell'][data-column-id='${text}']`);
    expect(cell).not.toBeNull();
    expect((cell as HTMLElement).style.position).toBe("sticky");
    expect((cell as HTMLElement).className).toContain("bg-card");
    // The unfrozen cell stands non-sticky.
    const other = document.querySelector(`[data-slot='docblocks/database-cell']:not([data-column-id='${text}'])`);
    expect((other as HTMLElement).style.position).not.toBe("sticky");
  });

  it("the manager's pin action commits the frozen list through the view's change", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text } = await seedTable(bridge);
    const onViewChange = vi.fn();

    render(<DatabaseTable bridge={bridge} tableId={tableId} onViewChange={onViewChange} />);
    for (let i = 0; i < 4; i++) await settleGrid();

    fireEvent.click(document.querySelector("[data-slot='docblocks/database-columns']")!);
    await until(
      () => document.querySelectorAll("[data-slot='docblocks/database-column-pin']").length === 2,
      "the columns popover"
    );

    const pin = document.querySelector(
      `[data-slot='docblocks/database-column-pin'][data-column-id='${text}']`
    ) as HTMLElement;
    fireEvent.click(pin);
    expect(onViewChange).toHaveBeenCalledWith({ frozenColumns: [text] });
  });

  it("pins and unpins a column from the header menu (the system roles included)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text } = await seedTable(bridge);
    render(<DatabaseTable bridge={bridge} tableId={tableId} />);
    await until(
      () => document.querySelector(`[data-slot='docblocks/database-cell'][data-column-id='${text}']`) !== null,
      "the grid"
    );
    const cell = () =>
      document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${text}']`)!;
    expect(cell().style.position).not.toBe("sticky");

    await openHeaderMenu(text);
    const pinItem = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
      (item) => item.textContent === "Pin column"
    )!;
    fireEvent.click(pinItem);
    await until(() => cell().style.position === "sticky", "the pinned column");

    // The menu's item stands the unpin's label over the frozen seat; the
    // pick returns the column to the unfrozen group.
    await openHeaderMenu(text);
    const unpinItem = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
      (item) => item.textContent === "Unpin column"
    )!;
    fireEvent.click(unpinItem);
    await until(() => cell().style.position !== "sticky", "the unpinned column");
  });

  it("keeps the frozen group sticky while a frozen column is dragged", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text, count } = await seedTable(bridge);
    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ frozenColumns: [text, count] }} />);
    await until(
      () => document.querySelector(`[data-slot='docblocks/database-header-cell'][data-column-id='${text}']`) !== null,
      "the grid"
    );
    const headerOf = (columnId: string) =>
      document.querySelector<HTMLElement>(
        `[data-slot='docblocks/database-header-cell'][data-column-id='${columnId}']`
      )!;
    const cellOf = (columnId: string) =>
      document.querySelector<HTMLElement>(`[data-slot='docblocks/database-cell'][data-column-id='${columnId}']`)!;

    fireEvent.pointerDown(headerOf(text), { clientX: 100, clientY: 5 });
    fireEvent.pointerMove(headerOf(text), { clientX: 160, clientY: 5 });
    // The dragged header and the stationary frozen ones keep the sticky
    // seat (the parting transform rides over it); the frozen data cells
    // stand the same.
    expect(headerOf(text).style.position).toBe("sticky");
    expect(headerOf(count).style.position).toBe("sticky");
    expect(cellOf(text).style.position).toBe("sticky");
    expect(cellOf(count).style.position).toBe("sticky");
    fireEvent.pointerUp(headerOf(text), { clientX: 160, clientY: 5 });
  });

  it("drops the drag's drafts when a column is unpinned (the column stands in one list)", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text, count } = await seedTable(bridge);
    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ frozenColumns: [text, count] }} />);
    await until(() => document.querySelector("[data-slot='docblocks/database-columns']") !== null, "the grid");
    fireEvent.click(document.querySelector("[data-slot='docblocks/database-columns']")!);
    await until(
      () => document.querySelectorAll("[data-slot='docblocks/database-column-pin']").length === 2,
      "the columns popover"
    );
    const gripOf = (columnId: string) =>
      document.querySelector<HTMLButtonElement>(
        `[data-slot='docblocks/database-column-move'][data-column-id='${columnId}']`
      )!;

    // The keyboard's move stands the frozen group's draft order…
    fireEvent.keyDown(gripOf(text), { key: "ArrowDown" });
    // …then the unpin's commit drops the drafts: the column stands in the
    // unfrozen list only.
    fireEvent.click(document.querySelector(`[data-slot='docblocks/database-column-pin'][data-column-id='${text}']`)!);
    await until(
      () =>
        document.querySelectorAll(`[data-slot='docblocks/database-column-move'][data-column-id='${text}']`).length ===
        1,
      "the single list's row"
    );
  });
});
