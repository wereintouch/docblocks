// @vitest-environment jsdom
// The frozen group's separator shadow: one strip along the frozen edge over
// the grid's full height, gated by the horizontal scroll position (the
// leftmost position stands no shadow, even under overflow).
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { DatabaseTable } from "../src";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { DEFAULT_DATABASE_COLUMN_WIDTH_PX } from "../src/database/grid/constants";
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

async function until(condition: () => unknown, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (condition()) return;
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
  await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [text]: "Hello" }, beforeRowId: null }] }, ctx());
  return { tableId, text };
}

/** The grid's scroller and table boxes: jsdom measures every box as zero,
 *  so the strip's height (the scroller's visible height capped by the
 *  table's) and the scroll position stand the explicit stubs. */
function stubGridBoxes(): { scroller: HTMLElement; table: HTMLElement } {
  const scroller = document.querySelector<HTMLElement>("[data-slot='docblocks/database-grid']")!;
  const table = document.querySelector<HTMLElement>("[data-slot='docblocks/database-table']")!;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => 200 });
  Object.defineProperty(scroller, "scrollLeft", { configurable: true, writable: true, value: 0 });
  Object.defineProperty(table, "offsetHeight", { configurable: true, get: () => 180 });
  return { scroller, table };
}

function frozenShadow(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-slot='docblocks/database-frozen-shadow']");
}

describe("the frozen group's separator shadow", () => {
  it("stands one strip along the frozen edge only while the content has scrolled under the group", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId, text } = await seedTable(bridge);
    render(<DatabaseTable bridge={bridge} tableId={tableId} view={{ frozenColumns: [text] }} />);
    await until(() => document.querySelector(`[data-slot='docblocks/database-cell']`) !== null, "the grid");

    const { scroller } = stubGridBoxes();
    fireEvent.scroll(scroller);
    await until(() => frozenShadow() === null, "the leftmost position's no shadow");

    // The first scrolled position stands the strip: the frozen group's
    // width (one default track) over the header + the rows.
    scroller.scrollLeft = 12;
    fireEvent.scroll(scroller);
    await until(() => frozenShadow() !== null, "the scrolled position's strip");
    const strip = frozenShadow()!;
    expect(strip.style.width).toBe(`${DEFAULT_DATABASE_COLUMN_WIDTH_PX}px`);
    expect(strip.style.height).toBe("180px");
    expect(strip.style.boxShadow).toContain("--docblocks-database-frozen-shadow");
    expect(strip.className).toContain("pointer-events-none");
    // The per-cell shadow stand is gone (the strip is the one shadow).
    expect(document.querySelector<HTMLElement>("[data-slot='docblocks/database-header-cell']")!.style.boxShadow).toBe(
      ""
    );

    // The leftmost position drops the strip again.
    scroller.scrollLeft = 0;
    fireEvent.scroll(scroller);
    await until(() => frozenShadow() === null, "the dropped strip");
  });

  it("stands no strip without a frozen group", async () => {
    const bridge = createMemoryDatabaseBridge();
    const { tableId } = await seedTable(bridge);
    render(<DatabaseTable bridge={bridge} tableId={tableId} />);
    await until(() => document.querySelector(`[data-slot='docblocks/database-cell']`) !== null, "the grid");

    const { scroller } = stubGridBoxes();
    scroller.scrollLeft = 12;
    fireEvent.scroll(scroller);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(frozenShadow()).toBeNull();
  });
});
