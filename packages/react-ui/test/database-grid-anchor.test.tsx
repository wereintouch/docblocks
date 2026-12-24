// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useRef, useState } from "react";

import { cellKeyOf } from "../src/database/grid/cell-text";
import { useGridAnchor } from "../src/database/grid/use-grid-anchor";
import type { GridAnchorMemory } from "../src/database/grid/use-grid-anchor";

const key = (row: string) => cellKeyOf(row, "c");

function Grid({ rows, memory, editing = false }: { rows: string[]; memory: GridAnchorMemory; editing?: boolean }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const selected = new Set(index !== null && rows[index] ? [key(rows[index])] : []);
  useGridAnchor({
    scrollerRef,
    tableRef,
    memory,
    ready: true,
    selectedCells: selected,
    editingCell: editing ? key("b") : null,
    selectCell: (row) => setIndex(rows.indexOf(row)),
    clearSelection: () => setIndex(null),
  });
  return (
    <div ref={scrollerRef} data-testid="scroll">
      <div ref={tableRef} tabIndex={0} data-testid="table">
        {rows.map((row, rowIndex) => (
          <div
            key={row}
            data-slot="docblocks/database-cell"
            data-row-id={row}
            data-column-id="c"
            onClick={() => setIndex(rowIndex)}
            data-selected={selected.has(key(row))}
          />
        ))}
      </div>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function geometry() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const scroller = this.closest<HTMLElement>('[data-testid="scroll"]');
    let top = 0;
    if (this.dataset.rowId) {
      const cells = Array.from(this.parentElement!.children);
      top = cells.indexOf(this) * 40 - (scroller?.scrollTop ?? 0);
    }
    return {
      top,
      bottom: top + (this.dataset.rowId ? 40 : 100),
      left: 0,
      right: 200,
      width: 200,
      height: 100,
      x: 0,
      y: top,
      toJSON: () => ({}),
    };
  });
}

it("retains the visible row offset and selected identity across refresh and reconnect", () => {
  geometry();
  const memory: GridAnchorMemory = {};
  const view = render(<Grid rows={["a", "b", "c", "d"]} memory={memory} />);
  const scroll = view.getByTestId("scroll");
  const table = view.getByTestId("table");
  act(() => {
    table.focus();
    fireEvent.click(table.children[1]!);
  });
  act(() => {
    scroll.scrollTop = 52;
    scroll.scrollLeft = 31;
    fireEvent.scroll(scroll);
  });
  view.rerender(<Grid rows={["x", "a", "b", "c", "d"]} memory={memory} />);
  expect(scroll.scrollTop).toBe(92);
  expect(scroll.scrollLeft).toBe(31);
  expect(table.children[2]!.getAttribute("data-selected")).toBe("true");
  view.unmount();
  const remount = render(<Grid rows={["x", "a", "c", "d"]} memory={memory} />);
  expect(remount.getByTestId("scroll").scrollTop).toBe(92);
  expect(remount.getByTestId("scroll").scrollLeft).toBe(31);
});

it("restores a focused single selection after remount without stealing outside focus", () => {
  geometry();
  const memory: GridAnchorMemory = {};
  const view = render(<Grid rows={["a", "b"]} memory={memory} />);
  act(() => {
    view.getByTestId("table").focus();
    fireEvent.click(view.getByTestId("table").children[1]!);
  });
  view.unmount();
  const again = render(<Grid rows={["b", "a"]} memory={memory} />);
  expect(again.getByTestId("table").children[0]!.getAttribute("data-selected")).toBe("true");
  expect(document.activeElement).toBe(again.getByTestId("table"));
  again.unmount();
  const outside = document.createElement("button");
  document.body.append(outside);
  outside.focus();
  const last = render(<Grid rows={["b", "a"]} memory={memory} />);
  expect(document.activeElement).toBe(outside);
  last.unmount();
  outside.remove();
});

it("restores a selected row whose identity contains a null character", () => {
  const memory: GridAnchorMemory = {};
  const view = render(<Grid rows={["a\u0000b", "a"]} memory={memory} />);
  fireEvent.click(view.getByTestId("table").children[0]!);
  expect(memory.selected).toEqual({ rowId: "a\u0000b", columnId: "c" });
  view.unmount();
  const again = render(<Grid rows={["a", "a\u0000b"]} memory={memory} />);
  expect(again.getByTestId("table").children[1]!.getAttribute("data-selected")).toBe("true");
});

it("does not silently retarget a keyboard selection when its row disappears", () => {
  geometry();
  const memory: GridAnchorMemory = {};
  const view = render(<Grid rows={["a", "b", "c"]} memory={memory} />);
  const table = view.getByTestId("table");
  fireEvent.click(table.children[1]!);
  view.rerender(<Grid rows={["a", "c"]} memory={memory} />);
  expect(table.querySelector('[data-selected="true"]')).toBeNull();
  expect(memory.selected).toBeUndefined();
});

it("does not focus the grid or end an edit when focus belongs elsewhere", () => {
  geometry();
  const memory: GridAnchorMemory = {};
  const view = render(
    <>
      <button>outside</button>
      <Grid rows={["a", "b"]} memory={memory} />
    </>
  );
  const table = view.getByTestId("table");
  act(() => {
    table.focus();
    fireEvent.click(table.children[1]!);
  });
  const outside = view.getByText("outside");
  act(() => {
    outside.focus();
  });
  view.rerender(
    <>
      <button>outside</button>
      <Grid rows={["b", "a"]} memory={memory} editing />
    </>
  );
  expect(document.activeElement).toBe(outside);
});
