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
});
