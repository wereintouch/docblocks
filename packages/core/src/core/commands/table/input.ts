import type { TextRun } from "@docblocks-core/schema";

interface TableMergeRect {
  row: number;
  col: number;
  rowspan: number;
  colspan: number;
}

/** A rectangular grid of paragraph runs. Coordinates covered by a merge must be empty. */
interface TableInput {
  rows: readonly (readonly (readonly TextRun[])[])[];
  merges?: readonly TableMergeRect[];
  indent?: number;
}

export type { TableInput, TableMergeRect };
