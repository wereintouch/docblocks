/**
 * core — Doc: Y.Doc + semantic commands + transactions + undo + fine-grained
 * reactivity. The only path for normal document editing.
 */
export {
  DetachedBlockError,
  DestroyedViewError,
  DocBlocksError,
  ExternalDatabaseError,
  InvalidAttributeError,
  InvalidAttrsError,
  InvalidCellValueError,
  InvalidChildError,
  InvalidGeometryError,
  InvalidMarkError,
  InvalidOperationError,
  InvalidRangeError,
  InvalidSelectionError,
  InvalidSnapshotError,
  UnknownBlockError,
  UnknownBlockTypeError,
  UnknownColumnError,
  UnknownRowError,
} from "./errors";
export { DEFAULT_TABLE_COLUMN_WIDTH } from "./commands";
export type {
  ChangeBlockTypeArgs,
  InsertBlockArgs,
  InsertBlockPosition,
  MarkInput,
  TableGridPoint,
  TableInput,
  TableMergeRect,
  ZOrderAction,
} from "./commands";
export type { Change } from "./events";
export { localOriginOf, MAINTENANCE_ORIGIN } from "./layout";
export { undoManagerOf } from "./history";
export { Doc, createDoc, fromJSON, loadDoc, openDoc } from "./doc";
export { resolveTableGrid } from "./read";
export type { CreateDocOptions, OpenDocOptions } from "./doc";
export { SelectionView, createSelection } from "./selection";
export type { Selection, TextPoint } from "./selection";
