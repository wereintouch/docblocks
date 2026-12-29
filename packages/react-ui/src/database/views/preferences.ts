import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { BridgeColumn, NamedViewConfig } from "../bridge";
import { DATABASE_ROW_HEIGHT_LINES } from "../grid/row-height";
import { type GridViewAttrs, storedFilter, summariesOverColumns } from "../grid/view-state";

function gridPreferences(config: NamedViewConfig): GridViewAttrs {
  return {
    columnOrder: config.grid.columnOrder,
    columnWidths: config.grid.columnWidths,
    hiddenColumns: config.grid.hiddenColumns,
    frozenColumns: config.grid.frozenColumns,
    rowHeight: config.grid.rowHeight,
    summaries: config.grid.summaries,
    filter: config.filter,
    sort: config.sort.map(({ fieldId, ...key }) => ({ columnId: fieldId, ...key })),
  };
}

function patchPreferences(config: NamedViewConfig, patch: Record<string, unknown>): NamedViewConfig {
  const grid = { ...config.grid };
  for (const key of [
    "columnWidths",
    "columnOrder",
    "hiddenColumns",
    "frozenColumns",
    "rowHeight",
    "summaries",
  ] as const) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value == null) delete grid[key];
    else if (key !== "rowHeight" || (typeof value === "string" && Object.hasOwn(DATABASE_ROW_HEIGHT_LINES, value))) {
      Object.assign(grid, { [key]: value });
    }
  }
  let filter = config.filter;
  if ("filter" in patch)
    filter = storedFilter(
      (patch.filter as DatabaseFilterPayload | null | undefined) ?? { logic: "and", conditions: [] }
    );
  let sort = config.sort;
  if ("sort" in patch) {
    const keys = (patch.sort as DatabaseSortKey[] | null | undefined) ?? [];
    sort = keys.map((key) => {
      const { columnId, direction } = key;
      // A rollback restores the original key after the draft has already dropped it.
      const nulls =
        "nulls" in key && (key.nulls === "first" || key.nulls === "last")
          ? key.nulls
          : config.sort.find(({ fieldId }) => fieldId === columnId)?.nulls;
      return { fieldId: columnId, direction, ...(nulls === undefined ? {} : { nulls }) };
    });
  }
  return { ...config, filter, sort, grid };
}

function pruneFilter(filter: DatabaseFilterPayload, known: Set<string>): DatabaseFilterPayload | null {
  const conditions = filter.conditions.filter(({ columnId }) => known.has(columnId));
  let changed = conditions.length !== filter.conditions.length;
  let groups = filter.groups;
  if (groups) {
    const next = groups.flatMap((group) => {
      const pruned = pruneFilter(group, known);
      if (pruned !== group) changed = true;
      return pruned === null ? [] : [pruned];
    });
    if (changed) groups = next;
  }
  if (!changed) return filter;
  if (conditions.length === 0 && (!groups || groups.length === 0)) return null;
  return { ...filter, conditions, ...(filter.groups !== undefined ? { groups } : {}) };
}

function prunePreferences(config: NamedViewConfig, columns: BridgeColumn[]): NamedViewConfig {
  const known = new Set(columns.map(({ id }) => id));
  const grid = { ...config.grid };
  const order = config.grid.columnOrder ?? [];
  const hidden = new Set(config.grid.hiddenColumns ?? []);
  const frozen = config.grid.frozenColumns ?? [];
  const frozenSet = new Set(frozen);
  const allIds = [...new Set([...order, ...columns.map(({ id }) => id)])];
  const visible = [
    ...frozen.filter((id) => !hidden.has(id)),
    ...allIds.filter((id) => !hidden.has(id) && !frozenSet.has(id)),
  ];
  if (grid.columnWidths !== undefined) {
    grid.columnWidths = grid.columnWidths.filter(
      (_, index) => visible[index] === undefined || known.has(visible[index])
    );
  }
  for (const key of ["columnOrder", "hiddenColumns", "frozenColumns"] as const) {
    if (grid[key] !== undefined) grid[key] = grid[key].filter((id) => known.has(id));
  }
  if (grid.summaries !== undefined) grid.summaries = summariesOverColumns(grid.summaries, columns);
  const board = {
    ...config.board,
    groupColumnId:
      config.board.groupColumnId !== null && known.has(config.board.groupColumnId) ? config.board.groupColumnId : null,
    titleColumnId:
      config.board.titleColumnId !== null && known.has(config.board.titleColumnId) ? config.board.titleColumnId : null,
    fieldIds: config.board.fieldIds.filter((id) => known.has(id)),
    ...(config.board.detailFieldIds !== undefined && {
      detailFieldIds: config.board.detailFieldIds.filter((id) => known.has(id)),
    }),
  };
  return {
    ...config,
    filter: pruneFilter(config.filter, known) ?? { logic: "and", conditions: [] },
    sort: config.sort.filter(({ fieldId }) => known.has(fieldId)),
    grid,
    board,
  };
}

export { gridPreferences, patchPreferences, prunePreferences };
