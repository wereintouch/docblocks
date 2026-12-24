import type { ImportLimits } from "docblocks-react-ui";

const UNCACHED = Symbol("missing formula cache");
const LIMITS: ImportLimits = {
  maxFileBytes: 20 * 1024 * 1024,
  maxExpandedBytes: 64 * 1024 * 1024,
  maxRows: 50_000,
  maxColumns: 200,
  maxCells: 1_000_000,
};

export { LIMITS, UNCACHED };
