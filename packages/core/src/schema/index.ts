/**
 * Schema v1 — data contract: public types and block/marks registries.
 * Zero dependencies by design.
 */
export {
  BLOCK_REGISTRY,
  CALLOUT_ICONS,
  DEFAULT_TABLE_COLUMN_WIDTH,
  LEAF_BLOCK_TYPES,
  MARK_REGISTRY,
  PAGE_BLOCK_TYPES,
  isRegisteredBlockType,
  isRegisteredMarkName,
} from "./registry";
export type { AttrSpec, BlockSpec, MarkFieldSpec, MarkSpec } from "./registry";
export {
  ATTRIBUTE_TYPES,
  DATABASE_RATING_STYLES,
  DATABASE_SUMMARY_OPS,
  DEFAULT_DATABASE_RATING,
  MAX_DATABASE_RATING,
  RESERVED_DOC_ATTRIBUTE_KEYS,
} from "./constants";
export type { DatabaseRating, DatabaseSummary } from "./database";
export { flattenDoc } from "./flatten";
export { ownsIndent } from "./utils";
export { isReservedId, RESERVED_ID_KEYS } from "./id-safety";
export { setOwn } from "./object-safety";
export { attributeOrderNormalized } from "./attribute-order";
export { CANVAS_ZORDER_TYPES, normalizeZOrder } from "./z-order";
export { buildTableGrid, isMergeableRect, spanOfValue } from "./table-grid";
export type { GridAnchor, GridCellInput, GridRect, TableGrid, TableGridBuild } from "./table-grid";
export { normalizeMerges } from "./table-merges";
export {
  checkDatabaseCellValue,
  validateBlockAttrs,
  validateCanvasBlock,
  validateDatabaseBlock,
  validateDoc,
  validateFrameContextFor,
  validateMarkSet,
} from "./validate";
export type { ValidationError } from "./validate";
export {
  isDocAttributeValue,
  isHexColor,
  isIso8601,
  isSafeEmbedSrc,
  isSafeLinkHref,
  linkHrefKindOf,
  normalizeHrefInput,
} from "./validate/utils";
export type { LinkHrefKind } from "./validate/utils";
export type { AttrsFor, Block, BlockAttrsPatch, BlockType } from "./block-union";
export type {
  AttributeType,
  BlockId,
  CalloutAttrs,
  CalloutBlock,
  CanvasRef,
  CanvasTextAttrs,
  CanvasTextBlock,
  CodeAttrs,
  CodeBlock,
  ConnectorAttrs,
  ConnectorBlock,
  ConnectorSector,
  DatabaseAttrs,
  DatabaseBlock,
  DatabaseCellType,
  DatabaseCellValue,
  DatabaseColumn,
  DatabaseFilterCondition,
  DatabaseFilterPayload,
  DatabaseSavedView,
  DatabaseSortKey,
  DocJSON,
  DocMeta,
  DocAttributeValue,
  DividerAttrs,
  DividerBlock,
  EmbedAttrs,
  EmbedBlock,
  FileAttrs,
  FileBlock,
  FrameAttrs,
  FrameBlock,
  Geometry,
  GroupAttrs,
  GroupBlock,
  HeadingAttrs,
  HeadingBlock,
  ImageAttrs,
  ImageBlock,
  ListItemAttrs,
  ListItemBlock,
  MentionRef,
  OpaqueBlock,
  PageIndent,
  ParagraphAttrs,
  ParagraphBlock,
  QuoteAttrs,
  QuoteBlock,
  RootBlock,
  ShapeAttrs,
  ShapeBlock,
  SurfaceAttrs,
  SurfaceBlock,
  TableCellAttrs,
  SyncEmbedAttrs,
  SyncEmbedBlock,
  SyncEmbedRef,
  TextAlign,
  TypedAttributeValue,
} from "./types";
export type { BlockContent, MarkName, MarkSet, MentionKind, MentionMark, TextRun } from "./text";
export type { TableAttrs, TableBlock, TableCellBlock, TableRowBlock } from "./table";
