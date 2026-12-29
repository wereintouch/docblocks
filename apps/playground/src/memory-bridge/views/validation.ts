import { BridgeError } from "docblocks-react-ui";

import { BLOCK_REGISTRY, validateBlockAttrs } from "docblocks-core";

const ROW_HEIGHTS = BLOCK_REGISTRY.database.attrs?.rowHeight?.values;

function record(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}

function jsonValue(value: unknown, ancestors = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (!Array.isArray(value) && !record(value)) return false;
  if (ancestors.has(value)) return false;
  ancestors.add(value);
  const valid = Array.isArray(value)
    ? Array.from(value).every((item) => jsonValue(item, ancestors))
    : Object.values(value).every((item) => jsonValue(item, ancestors));
  ancestors.delete(value);
  return valid;
}

function strings(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function lanes(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => item === null || typeof item === "string");
}

function filter(value: unknown): boolean {
  return (
    record(value) &&
    (value.logic === "and" || value.logic === "or") &&
    Array.isArray(value.conditions) &&
    value.conditions.every(
      (condition: unknown) =>
        record(condition) && typeof condition.columnId === "string" && typeof condition.op === "string"
    ) &&
    (value.groups == null || (Array.isArray(value.groups) && value.groups.every(filter)))
  );
}

function validateViewConfig(value: unknown): void {
  if (
    !jsonValue(value) ||
    !record(value) ||
    (value.kind !== "grid" && value.kind !== "kanban") ||
    !filter(value.filter) ||
    !Array.isArray(value.sort) ||
    !value.sort.every(
      (item: unknown) =>
        record(item) &&
        typeof item.fieldId === "string" &&
        (item.direction === "asc" || item.direction === "desc") &&
        (item.nulls === undefined || item.nulls === "first" || item.nulls === "last")
    ) ||
    !record(value.grid) ||
    (value.grid.summaries !== undefined &&
      validateBlockAttrs("database", { summaries: value.grid.summaries }).length > 0) ||
    (value.grid.rowHeight !== undefined &&
      (typeof value.grid.rowHeight !== "string" || !ROW_HEIGHTS?.includes(value.grid.rowHeight))) ||
    (value.grid.columnWidths !== undefined &&
      (!Array.isArray(value.grid.columnWidths) ||
        !value.grid.columnWidths.every((width: unknown) => typeof width === "number" && Number.isFinite(width)))) ||
    [value.grid.columnOrder, value.grid.hiddenColumns, value.grid.frozenColumns].some(
      (item) => item !== undefined && !strings(item)
    ) ||
    !record(value.board) ||
    !(value.board.groupColumnId === null || typeof value.board.groupColumnId === "string") ||
    !(value.board.titleColumnId === null || typeof value.board.titleColumnId === "string") ||
    !strings(value.board.fieldIds) ||
    (value.board.detailFieldIds !== undefined && !strings(value.board.detailFieldIds)) ||
    !lanes(value.board.laneOrder) ||
    !lanes(value.board.hiddenLanes)
  ) {
    throw new BridgeError("validation", "Invalid view configuration.");
  }
}

export { validateViewConfig };
