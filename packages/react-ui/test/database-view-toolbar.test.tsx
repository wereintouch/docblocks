// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { GridToolbarProps } from "../src/database/grid/GridToolbar";
import { GridToolbar } from "../src/database/grid/GridToolbar";
import { refEntryKey } from "../src/database/grid/use-ref-tables";

beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const columns = [
  { id: "status", name: "Status", type: "text", refKind: "enum" as const, refTableId: "statuses" },
  { id: "title", name: "Title", type: "text" },
];
const filter = { logic: "and" as const, conditions: [{ columnId: "status", op: "is", value: "todo" }] };
const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot='docblocks/${name}']`);
const click = (name: string) => fireEvent.click(slot(name)!);

function props(): GridToolbarProps {
  return {
    tableId: "table",
    table: { columns } as GridToolbarProps["table"],
    data: {
      table: { name: "Table" },
      rows: [{}],
      formulas: [],
      schemaRevision: "1",
      canUndo: true,
      canRedo: true,
    } as unknown as GridToolbarProps["data"],
    filter,
    onViewChange: vi.fn(),
    reversible: { checkStatus: vi.fn(), run: vi.fn() } as unknown as GridToolbarProps["reversible"],
    refTableData: {
      [refEntryKey({ tableId: "statuses" })]: {
        rowIds: ["todo", "done"],
        displays: { todo: "Todo", done: "Done" },
        colors: {},
      },
    },
    showName: true,
  };
}

describe("named view toolbar", () => {
  it("exposes only view controls in read-only mode and preserves legacy read-only behavior", () => {
    const base = props();
    const { rerender } = render(<GridToolbar {...base} readOnly />);
    expect(slot("database-columns")).toBeNull();
    expect(slot("database-sort")).toBeNull();
    expect(slot("database-filter")).toBeNull();
    expect(slot("database-row-height")).toBeNull();
    rerender(<GridToolbar {...base} readOnly namedViews />);
    for (const name of ["database-columns", "database-sort", "database-filter", "database-row-height"])
      expect(slot(name)).not.toBeNull();
    for (const name of [
      "database-add-row",
      "database-formula",
      "database-check-status",
      "database-undo",
      "database-redo",
    ])
      expect(slot(name)).toBeNull();
    expect(slot("database-name")?.tagName).toBe("SPAN");
  });

  it("offers row height for editable grids but not locked views or boards", () => {
    const base = props();
    const { rerender } = render(<GridToolbar {...base} namedViews />);
    expect(slot("database-add-row")).not.toBeNull();
    expect(slot("database-formula")).toBeNull();
    expect(slot("database-row-height")).not.toBeNull();
    rerender(<GridToolbar {...base} namedViews lockView />);
    expect(slot("database-row-height")).toBeNull();
    rerender(<GridToolbar {...base} namedViews board />);
    expect(slot("database-row-height")).toBeNull();
    rerender(<GridToolbar {...base} />);
    expect(slot("database-row-height")).not.toBeNull();
  });

  it("keeps unsupported sorting disabled for named views", () => {
    render(<GridToolbar {...props()} namedViews readOnly sortSupported={false} />);
    expect((slot("database-sort") as HTMLButtonElement).disabled).toBe(true);
  });

  it("applies view-only column and sort changes", async () => {
    const base = props();
    render(<GridToolbar {...base} namedViews readOnly />);
    click("database-columns");
    await waitFor(() => expect(slot("database-column-visibility")).not.toBeNull());
    click("database-column-visibility");
    expect(base.onViewChange).toHaveBeenCalledWith({ hiddenColumns: ["status"] });
    fireEvent.keyDown(
      document.querySelector<HTMLElement>("[data-slot='docblocks/database-column-move'][data-column-id='status']")!,
      { key: "ArrowDown" }
    );
    expect(base.onViewChange).toHaveBeenCalledWith({ columnOrder: ["title", "status"] });
    click("database-columns");
    await waitFor(() => expect(document.activeElement).toBe(slot("database-columns")));
    click("database-sort");
    await waitFor(() => expect(slot("sort-add")).not.toBeNull());
    click("sort-add");
    click("sort-apply");
    expect(base.onViewChange).toHaveBeenCalledWith({ sort: [{ columnId: "status", direction: "asc" }] });
  });

  it("selects enum values without catalog editing and resets a draft on keyed view switch", async () => {
    const base = props();
    const { rerender } = render(<GridToolbar key="a" {...base} namedViews readOnly />);
    click("database-filter");
    click("filter-value");
    await waitFor(() => expect(slot("database-enum-picker-row")).not.toBeNull());
    expect(document.querySelectorAll("[data-slot*='enum'][data-slot*='edit']")).toHaveLength(0);
    const done = document.querySelector<HTMLElement>("[data-option-value='done']")!;
    fireEvent.click(done);
    rerender(<GridToolbar key="b" {...base} namedViews readOnly />);
    click("database-filter");
    expect(slot("filter-value")?.textContent).toContain("Todo");
    click("filter-value");
    await waitFor(() => expect(document.querySelector("[data-option-value='done']")).not.toBeNull());
    fireEvent.click(document.querySelector<HTMLElement>("[data-option-value='done']")!);
    click("filter-apply");
    expect(base.onViewChange).toHaveBeenCalledWith({
      filter: { logic: "and", conditions: [{ columnId: "status", op: "is", value: "done" }] },
    });
  });
});
