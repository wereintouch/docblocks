/** The table's value checks (the width / the cell colors / the generated
 * ids) + the cell color writes. They run inside the caller's transaction;
 * none of them opens a transaction of its own. The layout's accessors stand
 * in the sibling common-layout.ts, the subtree-copy's helpers in
 * common-copy.ts, the width storage in widths.ts (the former common.ts's
 * stand). */
import * as Y from "yjs";

import { isReservedId, validateBlockAttrs } from "@docblocks-core/schema";

import { InvalidAttrsError, InvalidOperationError, formatValidationErrors } from "../../errors";
import { writeAttrValue } from "../../layout";
import { getBlockMap } from "../structure";

/** The minimum column width (the validator's `columnWidths` item min). */
const MIN_COLUMN_WIDTH = 50;

/** The width value check (the validator's item rule, no silent clamp). */
function assertWidth(width: number, tableId: string): void {
  if (typeof width !== "number" || !Number.isFinite(width) || width < MIN_COLUMN_WIDTH) {
    throw new InvalidAttrsError(
      `Invalid column width for table "${tableId}": a finite number >= ${MIN_COLUMN_WIDTH} (got ${width}).`
    );
  }
}

/**
 * The generated-id boundary check: a custom `generateId` can mint a
 * reserved id (an Object.prototype key), which would be lost on the JSON
 * export (the id-keyed-map trap) — callers obtain and check every
 * generated id BEFORE the first write, so a rejection leaves the document
 * untouched (no partial write to roll back).
 */
function assertGeneratedId(id: string, kind: "block" | "row" | "column" | "cell"): void {
  if (isReservedId(id)) {
    throw new InvalidOperationError(
      `The generated ${kind} id "${id}" is reserved (it collides with Object.prototype) and cannot be used.`
    );
  }
}

/** The cell color value check (the table-cell's hex color rule). */
function assertCellColor(key: "columnColor" | "rowColor", color: string, tableId: string): void {
  const errors = validateBlockAttrs("table-cell", { [key]: color });
  if (errors.length > 0) {
    throw new InvalidAttrsError(`Invalid ${key} for table "${tableId}": ${formatValidationErrors(errors)}`);
  }
}

/** Sets (or removes) one color attr on a cell inside the caller's transaction. */
function setCellColor(ydoc: Y.Doc, cellId: string, key: "columnColor" | "rowColor", color: string | null): void {
  const cell = getBlockMap(ydoc, cellId);
  if (cell === null) return;
  const attrs = cell.get("attrs");
  if (color === null) {
    if (attrs instanceof Y.Map) (attrs as Y.Map<unknown>).delete(key);
    return;
  }
  if (attrs instanceof Y.Map) {
    writeAttrValue(attrs as Y.Map<unknown>, key, color);
    return;
  }
  const fresh = new Y.Map<unknown>();
  writeAttrValue(fresh, key, color);
  cell.set("attrs", fresh);
}

/** Reads one color attr of a cell (null when absent or invalid). */
function readCellColor(ydoc: Y.Doc, cellId: string, key: "rowColor" | "columnColor"): string | null {
  const cell = getBlockMap(ydoc, cellId);
  if (cell === null) return null;
  const attrs = cell.get("attrs");
  if (!(attrs instanceof Y.Map)) return null;
  const value = (attrs as Y.Map<unknown>).get(key);
  return typeof value === "string" ? value : null;
}

export { assertCellColor, assertGeneratedId, assertWidth, readCellColor, setCellColor };
