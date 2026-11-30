/** The table's auto-sizing pure computation: the first row's plain text per
 * column (over the store's block snapshots) and the width's math (the
 * header-text base over the minimum floor, the proportional stretch to the
 * container's width). */
import { BLOCK_REGISTRY } from "docblocks-core";
import type { Block, BlockId, TableBlock } from "docblocks-core";

import { textOf } from "../../text/text-inner";
import { EMPTY_IDS, MIN_COLUMN_WIDTH } from "./constants";

/**
 * The plain text of the cell's content over the store's snapshots (the
 * read-only stand of the doc's `cellPlainText`): the cell's own text (the
 * soft breaks stand as the run's `\n`) first, then the text children's text
 * joined with `\n` between the blocks; the non-text children contribute
 * nothing to the text. Parts the cell carries no text in are skipped.
 */
function cellPlainTextOf(blocks: Readonly<Record<BlockId, Block>>, cellId: BlockId): string {
  const cell = blocks[cellId];
  if (cell === undefined || cell.type !== "table-cell") return "";
  const parts: string[] = [];
  const own = textOf("content" in cell ? cell.content : undefined);
  if (own !== "") parts.push(own);
  for (const childId of cell.children ?? EMPTY_IDS) {
    const block = blocks[childId];
    if (block === undefined || !BLOCK_REGISTRY[block.type].content) continue;
    const text = textOf("content" in block ? block.content : undefined);
    if (text !== "") parts.push(text);
  }
  return parts.join("\n");
}

/**
 * The first row's plain text per column (the auto-sizing's header basis).
 * The cell's `columnId` binding places the text on its column (the row's
 * cell order may diverge from the column order over the short-row race
 * residue); a merged header's text stands its anchor column (the covered
 * columns keep the empty stand — their base falls to the floor).
 */
function headerColumnTexts(blocks: Readonly<Record<BlockId, Block>>, table: TableBlock): string[] {
  const columns = table.columnOrder;
  const texts: string[] = new Array(columns.length).fill("");
  const rowId = table.children?.[0];
  if (rowId === undefined) return texts;
  const row = blocks[rowId];
  if (row === undefined || row.type !== "table-row") return texts;
  for (const cellId of row.children ?? EMPTY_IDS) {
    const cell = blocks[cellId];
    if (cell === undefined || cell.type !== "table-cell") continue;
    const columnId = cell.attrs?.columnId;
    const index = columnId === undefined ? -1 : columns.indexOf(columnId);
    if (index < 0 || texts[index] !== "") continue;
    const text = cellPlainTextOf(blocks, cellId);
    if (text !== "") texts[index] = text;
  }
  return texts;
}

/**
 * The auto-sized column widths (px). The base is a column's measured header
 * text width + the cell's box overhead (the padding + the border — the
 * text stands one line without the wrap), floored at the minimum width;
 * when the bases' sum stands under the container's width the columns
 * stretch proportionally so the table spans the content. The first
 * `length - 1` columns round independently; the last one absorbs the
 * rounding drift so the sum stands the container's width exactly (the
 * floor stands when the drift would dip the last column under it). A sum
 * at or over the container stands un-stretched (the overflow scrolls).
 */
function autoTableWidths(textWidths: number[], containerWidth: number): number[] {
  const bases = textWidths.map((width) => Math.max(Math.round(width), MIN_COLUMN_WIDTH));
  const sum = bases.reduce((total, width) => total + width, 0);
  if (containerWidth <= 0 || sum >= containerWidth) return bases;
  const scaled: number[] = [];
  for (let i = 0; i < bases.length - 1; i += 1) {
    scaled.push(Math.max(MIN_COLUMN_WIDTH, Math.round((bases[i]! * containerWidth) / sum)));
  }
  const last = Math.max(MIN_COLUMN_WIDTH, containerWidth - scaled.reduce((total, width) => total + width, 0));
  scaled.push(last);
  return scaled;
}

export { autoTableWidths, headerColumnTexts };
