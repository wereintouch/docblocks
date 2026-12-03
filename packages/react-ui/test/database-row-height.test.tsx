// @vitest-environment jsdom
// The row-height preset over the grid: the text cell's line-clamp (the
// medium / large presets wrap the text over two / four lines), the
// toolbar's menu (the three presets with the active's checkmark), and the
// pick's commit (one view-attr write). The header row is untouched.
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

async function seedTable(bridge: DatabaseBridge): Promise<{ tableId: string; text: string }> {
  const tableId = (await bridge.createTable({ name: "Tasks" }, ctx())).result.id;
  const text = (
    await bridge.createColumn(tableId, { column: { name: "Title", type: "text", position: 0, nullable: false } }, ctx())
  ).result.id;
  await bridge.batchRows(
    tableId,
    {
      ops: [
        { op: "create", row: { [text]: "a rather long title that wraps over the preset's lines" }, beforeRowId: null },
      ],
    },
    ctx()
  );
  return { tableId, text };
}

describe("the row-height preset over the grid", () => {
  it("the medium preset stands the two-line clamp on the text cell", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);

    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ rowHeight: "medium" }} />);
    for (let i = 0; i < 4; i++) await settleGrid();

    const display = document.querySelector("[data-slot='docblocks/database-cell-display']");
    expect(display).not.toBeNull();
    expect(display!.className).toContain("line-clamp-2");
    expect(display!.className).not.toContain("truncate");
  });

  it("the normal preset keeps the single-line truncate", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);

    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ rowHeight: "normal" }} />);
    for (let i = 0; i < 4; i++) await settleGrid();

    const display = document.querySelector("[data-slot='docblocks/database-cell-display']");
    expect(display!.className).toContain("truncate");
  });

  it("the menu's pick commits the preset through the view's change", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    const onViewChange = vi.fn();

    render(<DatabaseTable bridge={bridge} tableId={tableId} onViewChange={onViewChange} />);
    for (let i = 0; i < 4; i++) await settleGrid();

    const trigger = document.querySelector("[data-slot='docblocks/database-row-height']");
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger!);
    await until(
      () => document.querySelectorAll("[data-slot='docblocks/database-row-height-option']").length === 3,
      "the row-height menu"
    );

    const large = document.querySelector("[data-slot='docblocks/database-row-height-option'][data-value='large']");
    expect(large).not.toBeNull();
    fireEvent.click(large!);
    expect(onViewChange).toHaveBeenCalledWith({ rowHeight: "large" });
  });
});
