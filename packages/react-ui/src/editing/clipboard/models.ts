import type { BlockType, TableMergeRect, TextRun } from "docblocks-core";

/** A parsed paste block materialized into the document. */
interface MaterializedBlock {
  type: BlockType;
  /** The parser's indent (the re-base delta and the clamp at the insertion). */
  indent: number;
  attrs: Record<string, unknown>;
  runs: TextRun[];
  /** The table's even cell matrix (rows → columns → runs); the table type only. */
  rows?: TextRun[][][];
  /** The table's merged regions over the matrix's grid; the table type only. */
  merges?: TableMergeRect[];
}

export type { MaterializedBlock, TableMergeRect };
