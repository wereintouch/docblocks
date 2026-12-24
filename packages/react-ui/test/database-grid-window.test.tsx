// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createRef, useRef, useState } from "react";

import { GridRows } from "../src/database/grid/GridRows";
import type { GridRowsProps } from "../src/database/grid/GridRows";
import { cellKeyOf } from "../src/database/grid/cell-text";
import { gridRowWindow } from "../src/database/grid/grid-row-window";
import { useGridAnchor } from "../src/database/grid/use-grid-anchor";
import type { GridAnchorMemory } from "../src/database/grid/use-grid-anchor";

const renders = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/database/grid/cells", () => ({
  DatabaseCell: ({ rowId, rowIndex }: { rowId: string; rowIndex: number }) => {
    renders.count += 1;
    return <div data-slot="test-cell" data-row-id={rowId} data-row={rowIndex} />;
  },
  RowMenuCell: () => <div />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function AnchorGrid({ memory }: { memory: GridAnchorMemory }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const rows = Array.from({ length: 100 }, (_, index) => ({ rowId: `r${index}` }));
  useGridAnchor({
    scrollerRef,
    tableRef,
    memory,
    ready: true,
    rows,
    columns: [{ id: "c" }],
    selectedCells: selected,
    editingCell: null,
    selectCell: (row, column) => setSelected(new Set([cellKeyOf(row, column)])),
    clearSelection: () => setSelected(new Set()),
  });
  return (
    <div ref={scrollerRef}>
      <div ref={tableRef} data-selected={selected.has(cellKeyOf("r80", "c"))}>
        <div data-slot="docblocks/database-cell" data-row-id="r0" data-column-id="c" />
      </div>
    </div>
  );
}

it("leaves grids of at most 64 rows unwindowed", () => {
  expect(gridRowWindow(64, 800, 200, 40)).toEqual([0, 64]);
  expect(gridRowWindow(65, 800, 200, 40)).toEqual([12, 33]);
});

it("restores an off-window selection against the full logical rows", () => {
  const memory: GridAnchorMemory = {
    rows: Array.from({ length: 100 }, (_, index) => `r${index}`),
    columns: ["c"],
    selected: { rowId: "r80", columnId: "c" },
  };
  const view = render(<AnchorGrid memory={memory} />);
  expect(view.container.querySelector('[data-selected="true"]')).not.toBeNull();
  expect(memory.selected).toEqual({ rowId: "r80", columnId: "c" });
  expect(memory.rows).toHaveLength(100);
});

it("windows long grids and preserves logical indices while scrolling", () => {
  const scrollerRef = createRef<HTMLDivElement>();
  const tableRef = createRef<HTMLDivElement>();
  const rows = Array.from({ length: 100 }, (_, index) => ({ rowId: `r${index}`, cells: {} }));
  const props = {
    rows,
    columns: [{ id: "c" }],
    data: { revisionOf: () => undefined, nextCursor: null },
    selectedCells: new Set(),
    pasteRange: new Set(),
    editingCell: null,
    setEditingCell: vi.fn(),
    onCellPointerDown: () => vi.fn(),
    booleanPressRef: { current: { armed: false, toggledTs: 0 } },
    pendingRowId: null,
    refTableData: {},
    scrollerRef,
    tableRef,
    rowTrackPx: 40,
  } as unknown as GridRowsProps;
  const view = render(
    <div ref={scrollerRef}>
      <div ref={tableRef}>
        <GridRows {...props} />
      </div>
    </div>
  );
  const scroller = scrollerRef.current!;
  Object.defineProperty(scroller, "clientHeight", { value: 200 });
  vi.spyOn(tableRef.current!, "getBoundingClientRect").mockImplementation(() => ({
    top: -scroller.scrollTop,
    bottom: 0,
    left: 0,
    right: 0,
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));
  expect(view.container.querySelectorAll('[data-slot="test-cell"]').length).toBeLessThan(64);
  scroller.scrollTop = 2000;
  fireEvent.scroll(scroller);
  expect(view.container.querySelector('[data-row="50"]')).not.toBeNull();
  expect(view.container.querySelector('[data-row="0"]')).toBeNull();
  expect(view.container.querySelectorAll('[data-slot="test-cell"]').length).toBeLessThan(64);
  const before = renders.count;
  scroller.scrollTop = 2040;
  fireEvent.scroll(scroller);
  expect(renders.count - before).toBeLessThan(3);
  view.rerender(
    <div ref={scrollerRef}>
      <div ref={tableRef}>
        <GridRows {...props} editingCell={JSON.stringify(["r2", "c"])} pendingRowId="r99" />
      </div>
    </div>
  );
  expect(view.container.querySelector('[data-row="2"]')).not.toBeNull();
  expect(view.container.querySelector('[data-row="99"]')).not.toBeNull();
});
