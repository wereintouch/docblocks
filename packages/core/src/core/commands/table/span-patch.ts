/**
 * The generic attr path's structural span check: an `updateBlock` /
 * `removeBlockAttr` on a table-cell's `colspan` / `rowspan` stands the
 * merged region's geometry, so it is admitted only over the PROJECTED table
 * grid — the table's current cells with the post-write span — that stays
 * valid. The projection runs the shared `buildTableGrid` resolver BEFORE the
 * first write: a patch or a removal that would leave a clamped span (a run
 * past the table's edge or onto an occupied coordinate), a column collision
 * (two cells standing in one column), or a row overflow rejects with the
 * typed error, zero updates. The merge / split commands stand the structural
 * change that also drops / restores the covered cells; the generic path
 * stands the span values alone (the sparse table's region import writes its
 * anchor spans over it).
 */
import * as Y from "yjs";

import { buildTableGrid, spanOfValue } from "@docblocks-core/schema";

import { InvalidAttrsError } from "../../errors";
import { tableGridInputOf } from "../../read/table-grid";
import { blockTypeOf, findParent } from "../structure";

/** The table that owns the cell (cell → row → table); null when the cell stands outside a table. */
function tableOfCell(ydoc: Y.Doc, cellId: string): string | null {
  const rowId = findParent(ydoc, cellId);
  if (rowId === null || blockTypeOf(ydoc, rowId) !== "table-row") return null;
  const tableId = findParent(ydoc, rowId);
  if (tableId === null || blockTypeOf(ydoc, tableId) !== "table") return null;
  return tableId;
}

/**
 * The post-write grid over the cell's effective spans: the table's current
 * input with the cell's spans stood to the given values (the single-cell
 * default when the key stands absent). Null when the cell stands outside a
 * table — nothing to project, the registry's value rules alone bound it.
 */
function projectSpans(ydoc: Y.Doc, cellId: string, columnId: string | null, colspan: number, rowspan: number) {
  const tableId = tableOfCell(ydoc, cellId);
  const input = tableId === null ? null : tableGridInputOf(ydoc, tableId);
  if (input === null) return null;
  const rows = input.rows.map((cells) =>
    cells.map((cell) => (cell.id === cellId ? { ...cell, columnId, colspan, rowspan } : cell))
  );
  return buildTableGrid(input.columnIds, rows);
}

/**
 * Admits the span write when the projected grid stands valid (the shared
 * `buildTableGrid`'s defect lists stand empty: no clamped span, no column
 * collision, no row overflow). Throws the typed `InvalidAttrsError` before
 * any write otherwise.
 */
function assertValidSpanProjection(ydoc: Y.Doc, cellId: string, attrs: Record<string, unknown>): void {
  const colspan = spanOfValue(typeof attrs.colspan === "number" ? attrs.colspan : 1);
  const rowspan = spanOfValue(typeof attrs.rowspan === "number" ? attrs.rowspan : 1);
  const columnId = typeof attrs.columnId === "string" ? attrs.columnId : null;
  const build = projectSpans(ydoc, cellId, columnId, colspan, rowspan);
  if (build === null) return;
  const { clamped, collisions, overflow } = build;
  if (clamped.length === 0 && collisions.length === 0 && overflow.length === 0) return;
  const defects: string[] = [];
  if (clamped.length > 0) {
    defects.push(
      `the span(s) of ${clamped.map((anchor) => anchor.id).join(", ")} do not stand over the table's free coordinates`
    );
  }
  if (collisions.length > 0) defects.push(`${collisions.join(", ")} stand(s) in an occupied column`);
  if (overflow.length > 0) defects.push(`${overflow.join(", ")} overflow the row's free columns`);
  throw new InvalidAttrsError(
    `Invalid attrs for block "${cellId}": the span write leaves the table's grid invalid — ${defects.join("; ")}.`
  );
}

export { assertValidSpanProjection };
