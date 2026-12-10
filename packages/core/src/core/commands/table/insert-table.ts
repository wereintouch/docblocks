import type * as Y from "yjs";

import { InvalidOperationError } from "../../errors";
import { assertOpenedStateArrived, localOriginOf, writeBlock } from "../../layout";
import type { InsertBlockPosition } from "../block-write";
import { insertBlock } from "../insert-block";
import { getBlocks } from "../structure";
import { assertGeneratedId, rowsOf, tableOf } from "./common";
import type { TableInput } from "./input";
import { prepareTableInput } from "./prepare-input";

/** A fresh table has no pre-existing cells or merges to resolve. All row and column bindings are known before writing. */
function insertTable(ydoc: Y.Doc, generateId: () => string, input: TableInput, at?: InsertBlockPosition): string {
  assertOpenedStateArrived(ydoc);
  const { rows, cols } = prepareTableInput(input);
  const blocks = getBlocks(ydoc);
  const reserved = new Set<string>();
  const reserve = (kind: "block" | "column" | "row" | "cell", id = generateId()) => {
    if (typeof id !== "string" || !id || reserved.has(id) || blocks.has(id)) {
      throw new InvalidOperationError(`Expected a fresh, nonempty ${kind} id (got "${id}").`);
    }
    assertGeneratedId(id, kind);
    reserved.add(id);
    return id;
  };
  const id = reserve("block", at?.id);
  const columns = Array.from({ length: cols }, () => reserve("column"));
  const planned = rows.map((row) => ({
    id: reserve("row"),
    cells: row.map((cell) => ({ ...cell, id: reserve("cell"), paragraph: reserve("block") })),
  }));

  // insertBlock validates placement before its first write and stamps the single outer transaction.
  ydoc.transact(() => {
    let nextColumn = 0;
    const attrs = input.indent === undefined ? { cols } : { cols, indent: input.indent };
    insertBlock(ydoc, () => columns[nextColumn++]!, "table", attrs, { ...at, id });
    for (const row of planned) {
      writeBlock(blocks, row.id, { type: "table-row", children: row.cells.map((cell) => cell.id) }, id);
      for (const cell of row.cells) {
        const attrs = {
          columnId: columns[cell.col],
          ...(cell.colspan !== undefined && cell.colspan > 1 && { colspan: cell.colspan }),
          ...(cell.rowspan !== undefined && cell.rowspan > 1 && { rowspan: cell.rowspan }),
        };
        writeBlock(blocks, cell.id, { type: "table-cell", attrs, children: [cell.paragraph] }, row.id);
        writeBlock(blocks, cell.paragraph, { type: "paragraph", content: cell.runs }, cell.id);
      }
    }
    rowsOf(tableOf(ydoc, id), id).push(planned.map((row) => row.id));
  }, localOriginOf(ydoc));
  return id;
}

export { insertTable };
