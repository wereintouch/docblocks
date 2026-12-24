// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { BridgeColumn, DatabaseBridge } from "../src/database/bridge";
import { useColumnForm } from "../src/database/grid/use-column-form";
import { useDisplayColumns } from "../src/database/grid/use-display-columns";
import { useGridHeaderActions } from "../src/database/grid/use-grid-header-actions";
import type { useDatabaseTable } from "../src/database/use-database-table";
import { columnInverseOf, columnPatchOf, columnUndoPatchOf } from "../src/database/use-database-table/column-spec";

afterEach(cleanup);

const row: BridgeColumn = {
  id: "link",
  name: "Link",
  type: "text",
  refKind: "row",
  refTableId: "target",
  refMany: true,
  refDisplayColumn: "first",
  refJunctionTable: "junction",
  refColorColumn: "color",
};

function setup() {
  const describeTable = vi.fn(async (id: string) => ({
    table: { id, name: id },
    columns: [
      { id: "first", name: "First" },
      { id: "second", name: "Second" },
    ],
  }));
  const bridge = { describeTable, listTables: vi.fn(async () => []) } as unknown as DatabaseBridge;
  const data = {
    phase: "ready",
    table: { columns: [row] },
    capabilities: [],
    addColumn: vi.fn(async () => "created"),
    updateColumn: vi.fn(async () => undefined),
    renameColumn: vi.fn(async () => undefined),
  } as unknown as ReturnType<typeof useDatabaseTable>;
  const { result } = renderHook(() =>
    useColumnForm({
      bridge,
      tableId: "source",
      data,
      refTableData: {},
      readColumnOrder: () => undefined,
      onViewChange: () => undefined,
    })
  );
  return { result, data, describeTable };
}

it("selects a target display column on create and sends it in the column spec", async () => {
  const { result, data, describeTable } = setup();
  act(() => result.current.openCreateForm({ key: "row", type: "text", labelKey: "columnTypes.text", refKind: "row" }));
  act(() => result.current.onColumnRefPickChange("target"));
  await waitFor(() => expect(describeTable).toHaveBeenCalledWith("target"));
  await waitFor(() => expect(result.current.displayColumns?.map((column) => column.id)).toEqual(["first", "second"]));
  act(() => result.current.onColumnDisplayChange("second"));
  await act(async () => result.current.commitColumnForm());
  await waitFor(() =>
    expect(data.addColumn).toHaveBeenCalledWith(
      expect.objectContaining({ refTableId: "target", refDisplayColumn: "second" }),
      undefined
    )
  );
});

it("edits a row link and can restore its default without changing other reference settings", async () => {
  const { result, data } = setup();
  act(() => result.current.openColumnFormEdit(row));
  expect(result.current.columnForm?.refPick).toBe("target");
  expect(result.current.columnForm?.refDisplayColumn).toBe("first");
  act(() => result.current.onColumnDisplayChange(""));
  await act(async () => result.current.commitColumnForm());
  await waitFor(() => expect(data.updateColumn).toHaveBeenCalledWith("link", { refDisplayColumn: undefined }));
});

it("clears the nested display setting while preserving reference metadata and undo", () => {
  const column = {
    id: "link",
    name: "Link",
    type: "text",
    position: 0,
    nullable: true,
    revision: "1",
    reference: {
      kind: "row" as const,
      tableId: "target",
      many: true,
      displayColumnId: "first",
      junctionTableId: "junction",
      colorColumnId: "color",
    },
  };
  const settings = { refDisplayColumn: undefined };
  const patch = columnPatchOf(column, settings)!;
  expect(patch.reference).toEqual({
    kind: "row",
    tableId: "target",
    many: true,
    junctionTableId: "junction",
    colorColumnId: "color",
  });
  const inverse = columnInverseOf(column, settings, patch, true)!;
  expect(columnUndoPatchOf({ ...column, reference: patch.reference }, inverse)?.reference).toEqual(column.reference);
});

it("exposes row-link editing through header actions", () => {
  const openColumnFormEdit = vi.fn();
  const { result } = renderHook(() =>
    useGridHeaderActions({
      columns: [row],
      readOnly: false,
      data: {} as ReturnType<typeof useDatabaseTable>,
      form: { openColumnFormEdit } as unknown as ReturnType<typeof useColumnForm>,
      updateView: vi.fn(),
      onColumnPointerDown: vi.fn(),
      onColumnPointerUp: vi.fn(),
      onSeamPointerDown: vi.fn(),
      onDeleteColumn: vi.fn(),
    })
  );
  act(() => result.current.columnEditOptions(row)?.());
  expect(openColumnFormEdit).toHaveBeenCalledWith(row);
});

it("ignores a late target schema after switching tables", async () => {
  let release!: (value: { columns: { id: string; name: string }[] }) => void;
  const bridge = {
    describeTable: vi.fn((id: string) =>
      id === "old"
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({ columns: [{ id: "new", name: "New" }] })
    ),
  } as unknown as DatabaseBridge;
  const { result, rerender } = renderHook(({ id }) => useDisplayColumns(bridge, id, true), {
    initialProps: { id: "old" },
  });
  rerender({ id: "new" });
  await waitFor(() => expect(result.current?.map((column) => column.id)).toEqual(["new"]));
  await act(async () => release({ columns: [{ id: "old", name: "Old" }] }));
  expect(result.current?.map((column) => column.id)).toEqual(["new"]);
});
