import { BridgeError } from "docblocks-react-ui";

import { LIMITS } from "./constants";

function fail(reason: string, limit = false): never {
  throw new BridgeError(limit ? "limit_exceeded" : "validation", "Invalid import selection.", { details: { reason } });
}

function checkLimits(rows: number, columns: number): void {
  if (rows > LIMITS.maxRows) fail("max_rows", true);
  if (columns > LIMITS.maxColumns) fail("max_columns", true);
  if (rows * columns > LIMITS.maxCells) fail("max_cells", true);
}

function uniqueLabels(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name, index) => {
    const base = name.trim() || `Column ${index + 1}`;
    let label = base;
    let suffix = 2;
    while (used.has(label)) label = `${base} ${suffix++}`;
    used.add(label);
    return label;
  });
}

function isHeaderText(cell: unknown): boolean {
  return (
    typeof cell === "string" &&
    cell.trim() !== "" &&
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cell.trim())
  );
}

export { checkLimits, fail, isHeaderText, uniqueLabels };
