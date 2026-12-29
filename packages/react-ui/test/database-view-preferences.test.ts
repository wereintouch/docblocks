// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BridgeColumn, NamedViewConfig } from "../src/database/bridge";
import { useGridColumns } from "../src/database/grid/use-grid-columns";
import { type GridViewAttrs, pruneColumnFromView } from "../src/database/grid/view-state";
import { blockPreferences } from "../src/database/views/block-preferences";
import { gridPreferences, patchPreferences, prunePreferences } from "../src/database/views/preferences";
import { deferred } from "./database-stream-recovery.helpers";

const config: NamedViewConfig = {
  kind: "kanban",
  filter: { logic: "or", conditions: [{ columnId: "a", op: "is", value: "9007199254740993" }], groups: null },
  sort: [
    { fieldId: "a", direction: "asc", nulls: "last" },
    { fieldId: "b", direction: "desc", nulls: "first" },
  ],
  grid: { columnOrder: ["a", "gone", "b"], frozenColumns: ["gone"], columnWidths: [111, 222, 333] },
  board: {
    groupColumnId: "gone",
    titleColumnId: "b",
    fieldIds: ["gone", "a"],
    laneOrder: [null, "x"],
    hiddenLanes: ["x"],
  },
};
const columns: BridgeColumn[] = [
  { id: "a", name: "A", type: "text" },
  { id: "b", name: "B", type: "text" },
];

const summaries = [
  { columnId: "a", op: "countFilled" },
  { columnId: "gone", op: "max" },
] satisfies NonNullable<GridViewAttrs["summaries"]>;

it("retains block and named summaries, prunes only missing IDs, and supports reset", () => {
  const block = blockPreferences({ hiddenColumns: ["a"], summaries });
  expect(block.grid.summaries).toEqual(summaries);
  expect(gridPreferences(block).summaries).toEqual(summaries);
  const draft = patchPreferences(block, { summaries });
  expect(draft.grid.summaries).toEqual(summaries);
  expect(prunePreferences(draft, columns).grid.summaries).toEqual([summaries[0]]);
  expect(patchPreferences(draft, { summaries: [] }).grid.summaries).toEqual([]);
  expect(patchPreferences(draft, { summaries: null }).grid).not.toHaveProperty("summaries");
  expect(prunePreferences(config, columns).grid).not.toHaveProperty("summaries");
});

it("prunes deleted summaries with the full schema and omits an unchanged field from the patch", () => {
  const visible = [{ id: "b" }];
  const schema = [...columns, { id: "gone" }];
  expect(pruneColumnFromView({ summaries }, "gone", visible, schema)).toEqual({ summaries: [summaries[0]] });
  expect(pruneColumnFromView({ summaries }, "b", visible, schema)).toEqual({});
  expect(pruneColumnFromView({}, "gone", visible, schema)).toEqual({});
});

it.each([false, true])("rolls back a failed delete without overwriting newer summaries (%s)", async (edit) => {
  let attrs: GridViewAttrs = { summaries, hiddenColumns: ["a"] };
  const schemaColumns: BridgeColumn[] = [...columns, { id: "gone", name: "Gone", type: "text" }];
  const { gate, release } = deferred();
  let atDelete: GridViewAttrs["summaries"];
  const removeColumn = vi.fn(async () => {
    atDelete = attrs.summaries;
    await gate;
    throw new Error("Cannot delete");
  });
  const viewSession = {};
  const onViewChange = (patch: Record<string, unknown>) => {
    attrs = { ...attrs, ...patch };
  };
  const { result, unmount } = renderHook(() =>
    useGridColumns({
      ...attrs,
      schemaColumns,
      readView: () => attrs,
      readOnly: false,
      viewSession,
      onViewChange,
      removeColumn,
    })
  );
  try {
    expect(result.current.effectiveSummaries).toEqual(summaries);
    act(() => result.current.deleteColumn("gone"));
    expect(removeColumn).toHaveBeenCalledWith("gone");
    expect(atDelete).toEqual([summaries[0]]);
    expect(attrs.summaries).toEqual([summaries[0]]);
    const newer = [{ columnId: "b", op: "unique" }] satisfies NonNullable<GridViewAttrs["summaries"]>;
    if (edit) onViewChange({ summaries: newer });
    await act(async () => {
      release();
      await gate;
    });
    expect(attrs.summaries).toEqual(edit ? newer : summaries);
  } finally {
    unmount();
  }
});

describe("named view preferences", () => {
  it("maps wire filter and sort into grid attributes without changing exact operands", () => {
    expect(gridPreferences(config)).toEqual({
      ...config.grid,
      filter: config.filter,
      sort: [
        { columnId: "a", direction: "asc", nulls: "last" },
        { columnId: "b", direction: "desc", nulls: "first" },
      ],
    });
  });

  it("merges host patches, retains null ordering by field across reorder, and ignores document keys", () => {
    const result = patchPreferences(config, {
      sort: [
        { columnId: "b", direction: "asc" },
        { columnId: "a", direction: "desc" },
      ],
      columnOrder: undefined,
      hiddenColumns: [],
      rowHeight: "tall",
      height: 500,
    });
    expect(result).toEqual({
      ...config,
      sort: [
        { fieldId: "b", direction: "asc", nulls: "first" },
        { fieldId: "a", direction: "desc", nulls: "last" },
      ],
      grid: { frozenColumns: ["gone"], columnWidths: [111, 222, 333], hiddenColumns: [] },
    });
    expect(config.grid.columnOrder).toEqual(["a", "gone", "b"]);
  });

  it.each(["normal", "medium", "large"])("retains %s row height until reset", (rowHeight) => {
    const saved = patchPreferences(config, { rowHeight });
    expect(saved.grid.rowHeight).toBe(rowHeight);
    expect(gridPreferences(prunePreferences(saved, columns)).rowHeight).toBe(rowHeight);
    expect(patchPreferences(saved, { rowHeight: null }).grid).not.toHaveProperty("rowHeight");
    expect(patchPreferences(saved, { rowHeight: undefined }).grid).not.toHaveProperty("rowHeight");
  });

  it("preserves absent null ordering and accepts null resets", () => {
    const result = patchPreferences(
      { ...config, sort: [{ fieldId: "a", direction: "asc" }] },
      { sort: [{ columnId: "a", direction: "desc" }], filter: null, frozenColumns: null }
    );
    expect(result.sort).toEqual([{ fieldId: "a", direction: "desc" }]);
    expect(result.filter).toEqual({ logic: "and", conditions: [] });
    expect(result.grid).not.toHaveProperty("frozenColumns");
  });

  it("omits unset operands on valueless predicates before sending named configs", () => {
    const result = patchPreferences(config, {
      filter: {
        logic: "or",
        conditions: [],
        groups: [{ logic: "and", conditions: [{ columnId: "a", op: "empty", value: undefined }] }],
      },
    });
    expect(result.filter.groups?.[0]?.conditions[0]).not.toHaveProperty("value");
  });

  it("supports filter and sort reset", () => {
    const result = patchPreferences(config, { filter: undefined, sort: undefined, columnWidths: undefined });
    expect(result.filter).toEqual({ logic: "and", conditions: [] });
    expect(result.sort).toEqual([]);
    expect(result.grid).not.toHaveProperty("columnWidths");
    expect(result.board).toEqual(config.board);
  });

  it("prunes missing fields and rebases widths in frozen visible order", () => {
    const result = prunePreferences(
      {
        ...config,
        filter: {
          logic: "and",
          conditions: [{ columnId: "gone", op: "is" }],
          groups: [
            { logic: "or", conditions: [{ columnId: "a", op: "is", value: null }], groups: null },
            { logic: "or", conditions: [{ columnId: "gone", op: "is" }] },
          ],
        },
        sort: [...config.sort, { fieldId: "gone", direction: "asc" }],
      },
      columns
    );
    expect(result.filter).toEqual({
      logic: "and",
      conditions: [],
      groups: [{ logic: "or", conditions: [{ columnId: "a", op: "is", value: null }], groups: null }],
    });
    expect(result.sort).toEqual(config.sort);
    expect(result.grid).toEqual({ columnOrder: ["a", "b"], frozenColumns: [], columnWidths: [222, 333] });
    expect(result.board).toEqual({ ...config.board, groupColumnId: null, fieldIds: ["a"] });
  });

  it("prunes dialog fields separately and preserves an explicitly empty selection", () => {
    const board = { ...config.board, detailFieldIds: ["gone"] };
    expect(prunePreferences({ ...config, board }, columns).board).toMatchObject({
      fieldIds: ["a"],
      detailFieldIds: [],
    });
    expect(prunePreferences(config, columns).board).not.toHaveProperty("detailFieldIds");
  });

  it("does not clean unrelated empty groups or layout when all fields exist", () => {
    const original: NamedViewConfig = {
      ...config,
      grid: { columnOrder: ["a", "b"], hiddenColumns: ["a"], columnWidths: [123] },
      board: { ...config.board, groupColumnId: "a", fieldIds: ["a"] },
      filter: { logic: "or", conditions: [], groups: [{ logic: "and", conditions: [], groups: null }] },
    };
    expect(prunePreferences(original, columns)).toEqual(original);
  });
});
