/** Shared table layout primitives: the Yjs accessors (typed errors on a
 * corrupt layout), the value checks, the `cols`/color writes, the width
 * storage, and the subtree-copy helpers. They run inside the caller's
 * transaction; none of them opens a transaction of its own. The modules'
 * split: the layout's accessors + the structural bounds (common-layout),
 * the value's checks + the colors (common-values), the width storage
 * (widths), the subtree-copy's helpers (common-copy). */
import { DEFAULT_TABLE_COLUMN_WIDTH } from "@docblocks-core/schema";

export {
  assertIndex,
  assertInsertIndex,
  assertValidCellColumnBinding,
  cellsOf,
  columnOrderOf,
  deleteOrderEntries,
  insertOrderEntry,
  rowOf,
  rowsOf,
  tableOf,
} from "./common-layout";
export { assertCellColor, assertGeneratedId, assertWidth, readCellColor, setCellColor } from "./common-values";
export {
  WIDTHS_AUX_NAME,
  clearTableAux,
  clearWidthStore,
  createWidthsMap,
  deleteWidthEntry,
  readWidthEntry,
  tableColumnIdsOf,
  widthStoreHas,
  widthsMapOf,
  writeWidthEntry,
  writeWidthsPatch,
} from "./widths";
export {
  clearBlockChildren,
  collectSubtree,
  convertLastColumnToParagraph,
  convertToParagraph,
  snapshotSubtree,
  writeSubtreeCopy,
} from "./common-copy";
export { DEFAULT_TABLE_COLUMN_WIDTH };
