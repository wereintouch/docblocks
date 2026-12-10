import { validateBlockAttrs, validateMarkSet } from "@docblocks-core/schema";
import type { MarkSet, TextRun } from "@docblocks-core/schema";

import {
  InvalidAttrsError,
  InvalidMarkError,
  InvalidOperationError,
  InvalidRangeError,
  formatValidationErrors,
} from "../../errors";
import type { TableInput } from "./input";

interface PreparedCell {
  col: number;
  runs: readonly TextRun[];
  colspan?: number;
  rowspan?: number;
}

function record(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null) && Object.keys(value).every((key) => keys.includes(key));
}

function denseArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === value.length && keys.every((key, index) => key === String(index));
}

function prepareRuns(value: unknown): TextRun[] {
  if (!denseArray(value)) throw new InvalidOperationError("Cell content must be a dense array of runs.");
  return value.map((run) => {
    if (!record(run, ["text", "marks"]) || typeof run.text !== "string") {
      throw new InvalidOperationError("A run must contain text and marks only, with text as a string.");
    }
    const errors = validateMarkSet("paragraph", run.marks);
    if (errors.length > 0) throw new InvalidMarkError(`Invalid marks: ${formatValidationErrors(errors)}`);
    const marks = run.marks as MarkSet;
    const snapshot: MarkSet = {};
    for (const [name, mark] of Object.entries(marks)) {
      snapshot[name] = typeof mark === "object" && mark !== null ? { ...mark } : mark;
    }
    return { text: run.text, marks: snapshot };
  });
}

function prepareTableInput(input: TableInput): { cols: number; rows: PreparedCell[][] } {
  if (!record(input, ["rows", "merges", "indent"]) || !denseArray(input.rows) || input.rows.length === 0) {
    throw new InvalidOperationError("Table input must contain a nonempty dense grid.");
  }
  if (Object.hasOwn(input, "indent")) {
    const errors = validateBlockAttrs("table", { indent: input.indent });
    if (errors.length > 0) throw new InvalidAttrsError(`Invalid table indent: ${formatValidationErrors(errors)}`);
  }
  const first = input.rows[0];
  if (!denseArray(first) || first.length === 0) throw new InvalidOperationError("Table rows must be nonempty.");
  const cols = first.length;
  const grid = input.rows.map((row) => {
    if (!denseArray(row) || row.length !== cols)
      throw new InvalidOperationError("Table rows must be rectangular and dense.");
    return row.map(prepareRuns);
  });
  const merges = input.merges === undefined ? [] : input.merges;
  if (!denseArray(merges)) throw new InvalidOperationError("Table merges must be a dense array.");
  const covered = new Set<number>();
  const anchors = new Map<number, { colspan: number; rowspan: number }>();
  for (const merge of merges) {
    if (!record(merge, ["row", "col", "rowspan", "colspan"])) throw new InvalidOperationError("Invalid merge shape.");
    const { row, col, rowspan, colspan } = merge;
    if (
      typeof row !== "number" ||
      typeof col !== "number" ||
      typeof rowspan !== "number" ||
      typeof colspan !== "number" ||
      !Number.isSafeInteger(row) ||
      !Number.isSafeInteger(col) ||
      !Number.isSafeInteger(rowspan) ||
      !Number.isSafeInteger(colspan) ||
      row < 0 ||
      col < 0 ||
      rowspan < 1 ||
      colspan < 1 ||
      row >= grid.length ||
      col >= cols ||
      rowspan > grid.length - row ||
      colspan > cols - col
    ) {
      throw new InvalidRangeError("Merge coordinates and spans must be safe integers within the grid.");
    }
    const anchor = row * cols + col;
    for (let r = row; r < row + rowspan; r++) {
      for (let c = col; c < col + colspan; c++) {
        const key = r * cols + c;
        if (covered.has(key)) throw new InvalidOperationError("Table merges must not overlap.");
        if (key !== anchor && grid[r]![c]!.some((run) => run.text.length > 0)) {
          throw new InvalidOperationError("Covered cells must be empty.");
        }
        covered.add(key);
      }
    }
    anchors.set(anchor, { colspan, rowspan });
  }
  return {
    cols,
    rows: grid.map((row, r) =>
      row.flatMap((runs, col) => {
        const key = r * cols + col;
        const span = anchors.get(key);
        return covered.has(key) && span === undefined ? [] : [{ col, runs, ...span }];
      })
    ),
  };
}

export { prepareTableInput };
