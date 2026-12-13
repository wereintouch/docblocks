// @vitest-environment jsdom
// The grid's Shift+Enter: a single selected cell inserts a row right under
// it (the visible successor's seat) and re-seats the selection in the same
// column; a rectangle / no selection / the edit's own input stand no stand.
import { describe, expect, it, vi } from "vitest";

import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import type { BridgeColumn } from "../src/database/bridge";
import { cellKeyOf } from "../src/database/grid/cell-text";
import { handleGridCellKeyDown } from "../src/database/grid/grid-cell-keyboard";
import type { GridCellKeyboardContext } from "../src/database/grid/grid-cell-keyboard";
import type { GridCellSelectionFrame } from "../src/database/grid/use-grid-cell-interaction";
import type { RefTableDataMap } from "../src/database/grid/use-ref-tables";
import type { UseDatabaseTable } from "../src/database/use-database-table";

const col = (id: string): BridgeColumn => ({ id, name: id, type: "text" }) as BridgeColumn;

function event(partial: Record<string, unknown>): ReactKeyboardEvent<HTMLDivElement> {
  return {
    key: "Enter",
    shiftKey: true,
    metaKey: false,
    ctrlKey: false,
    target: document.createElement("div"),
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...partial,
  } as unknown as ReactKeyboardEvent<HTMLDivElement>;
}

function context(
  insertRow: ReturnType<typeof vi.fn>,
  selectionFrame: GridCellSelectionFrame | null,
  setSelectionFrame: ReturnType<typeof vi.fn>,
  rows: UseDatabaseTable["rows"] = [
    { rowId: "r1", cells: {} },
    { rowId: "r2", cells: {} },
  ]
): GridCellKeyboardContext {
  return {
    tableId: "t",
    refTableData: {} as RefTableDataMap,
    readOnly: false,
    rows,
    columns: [col("c1"), col("c2")],
    locale: "en",
    data: { insertRow } as unknown as UseDatabaseTable,
    selectionFrame,
    editingCell: null,
    selectedCells: new Set([cellKeyOf("r1", "c1")]),
    setSelectionFrame,
    setEditingCell: vi.fn(),
  } as unknown as GridCellKeyboardContext;
}

describe("the grid's Shift+Enter", () => {
  it("inserts a row under the single selected cell and re-seats the selection in the same column", async () => {
    const insertRow = vi.fn().mockResolvedValue("new");
    const setSelectionFrame = vi.fn();
    const evt = event({});
    handleGridCellKeyDown(
      evt,
      context(insertRow, { anchorR: 0, anchorC: 1, cursorR: 0, cursorC: 1 }, setSelectionFrame)
    );

    expect(evt.preventDefault).toHaveBeenCalled();
    expect(evt.stopPropagation).toHaveBeenCalled();
    expect(insertRow).toHaveBeenCalledWith({}, { beforeRowId: "r2" });
    await Promise.resolve();
    expect(setSelectionFrame).toHaveBeenCalled();
    const firstCall = setSelectionFrame.mock.calls[0];
    expect(firstCall).toBeDefined();
    const updater = firstCall![0] as (frame: GridCellSelectionFrame | null) => GridCellSelectionFrame | null;
    expect(updater({ anchorR: 0, anchorC: 1, cursorR: 0, cursorC: 1 })).toEqual({
      anchorR: 1,
      anchorC: 1,
      cursorR: 1,
      cursorC: 1,
    });
  });

  it("a rectangle selection stands no insert", () => {
    const insertRow = vi.fn();
    const evt = event({});
    handleGridCellKeyDown(evt, context(insertRow, { anchorR: 0, anchorC: 0, cursorR: 1, cursorC: 1 }, vi.fn()));
    expect(insertRow).not.toHaveBeenCalled();
    expect(evt.preventDefault).not.toHaveBeenCalled();
  });

  it("the edit's own input keeps the native line break", () => {
    const insertRow = vi.fn();
    const evt = event({ target: document.createElement("textarea") });
    handleGridCellKeyDown(evt, context(insertRow, { anchorR: 0, anchorC: 0, cursorR: 0, cursorC: 0 }, vi.fn()));
    expect(insertRow).not.toHaveBeenCalled();
  });

  it("the read-only stand is a no-op", () => {
    const insertRow = vi.fn();
    const ctx = context(insertRow, { anchorR: 0, anchorC: 0, cursorR: 0, cursorC: 0 }, vi.fn());
    handleGridCellKeyDown(event({}), { ...ctx, readOnly: true });
    expect(insertRow).not.toHaveBeenCalled();
  });
});
