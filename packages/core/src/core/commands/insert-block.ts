/**
 * The block structure insert command: insertBlock. A command validates
 * first (typed errors, no silent no-ops) and then mutates in one
 * transaction with the local origin.
 */
import * as Y from "yjs";

import {
  BLOCK_REGISTRY,
  isRegisteredBlockType,
  isReservedId,
  isSafeEmbedSrc,
  validateBlockAttrs,
  validateCanvasBlock,
  validateFrameContextFor,
} from "@docblocks-core/schema";
import type { BlockId, BlockType, ValidationError } from "@docblocks-core/schema";

import {
  DetachedBlockError,
  InvalidAttrsError,
  InvalidChildError,
  InvalidOperationError,
  UnknownBlockError,
  UnknownBlockTypeError,
  formatValidationErrors,
} from "../errors";
import { assertOpenedStateArrived, columnIdsOf, localTransact } from "../layout";
import { rawIndex, visibleOrder } from "../layout/converted-paragraph";
import { readMeta } from "../read";
import { isPlainObject, writeNewBlock } from "./block-write";
import type { InsertBlockPosition } from "./block-write";
import { assertValidDatabaseInsert } from "./database";
import { insertTableCellPosition } from "./insert-table-cell-position";
import { blockTypeOf, childrenOf, getBlocks, indentJumpViolation, indentOfBlock } from "./structure";
import { assertGeneratedId, writeWidthEntry } from "./table/common";
import { CANVAS_ZORDER_TYPES, refreshSurfaceZIndex } from "./z-order";

/** Inserts a new block under `at.parent` (default: root) after `at.after` (default: appended). */
function insertBlock(
  ydoc: Y.Doc,
  generateId: () => string,
  type: BlockType,
  attrs: unknown,
  at?: InsertBlockPosition
): BlockId {
  if (!isRegisteredBlockType(type)) throw new UnknownBlockTypeError(`Unknown block type "${String(type)}".`);
  if (type === "root") throw new InvalidOperationError("The root block already exists and cannot be inserted.");

  // An explicit id must be fresh (a deterministic concurrent insert — the
  // tail paragraph — is idempotent at the write, not a re-insert).
  const explicitId = at?.id;
  if (explicitId !== undefined) {
    if (explicitId === "") throw new InvalidOperationError("An explicit block id must be a non-empty string.");
    if (getBlocks(ydoc).has(explicitId)) {
      throw new InvalidOperationError(`A block with id "${explicitId}" already exists.`);
    }
  }

  // The table's initial column count (a creation hint, not an attr): the
  // columnOrder is seeded with the given number of column ids (default 1). The
  // hint is extracted before the attrs validation (it is not a stored attr).
  let tableAttrs = attrs;
  let initialCols = 1;
  if (type === "table" && isPlainObject(attrs) && typeof attrs.cols === "number") {
    initialCols = attrs.cols;
    if (!Number.isInteger(initialCols) || initialCols < 1) {
      throw new InvalidAttrsError(
        `Invalid attrs for block type "table": the initial column count must be an integer >= 1 (got ${initialCols}).`
      );
    }
    const rest: Record<string, unknown> = { ...attrs };
    delete rest.cols;
    tableAttrs = rest;
  }

  const attrErrors = validateBlockAttrs(type, tableAttrs);
  if (attrErrors.length > 0) {
    throw new InvalidAttrsError(`Invalid attrs for block type "${type}": ${formatValidationErrors(attrErrors)}`);
  }
  const callerWidths = type === "table" && isPlainObject(tableAttrs) ? tableAttrs.columnWidths : undefined;
  if (Array.isArray(callerWidths) && callerWidths.length !== initialCols) {
    throw new InvalidAttrsError(
      `Invalid attrs for block type "table": columnWidths must hold exactly ${initialCols} width(s); found ${callerWidths.length}.`
    );
  }

  // The canvas's block-level attrs invariants (the points tuples, the
  // connector refs) are checked on the post-insert attrs (the registry
  // attrs spec expresses only the per-attr rules).
  if (type === "shape" || type === "connector") {
    const canvasErrors: ValidationError[] = [];
    validateCanvasBlock(type, { type, attrs }, "blocks.new", canvasErrors);
    if (canvasErrors.length > 0) {
      throw new InvalidAttrsError(`Invalid attrs for block type "${type}": ${formatValidationErrors(canvasErrors)}`);
    }
  }

  // The embed's kind x src cross-field rule (the unsafe scheme stands the
  // XSS over the consumer's sandbox grant / the phishing surface).
  if (type === "embed" && isPlainObject(tableAttrs) && typeof tableAttrs.src === "string") {
    const kind = typeof tableAttrs.kind === "string" ? tableAttrs.kind : "iframe";
    if (!isSafeEmbedSrc(kind, tableAttrs.src)) {
      throw new InvalidAttrsError(
        `Invalid attrs for block type "embed": the src is not a safe URL for kind "${kind}" (absolute http/https only; the html kind stands the data:text/html snippet additionally).`
      );
    }
  }

  // An opened doc's default parent is the doc root, which arrives with the
  // server's state: before it lands there is no parent to insert into (the
  // typed state-not-arrived rejection, not a misleading unknown block).
  assertOpenedStateArrived(ydoc);
  const parentId = at?.parent ?? readMeta(ydoc).id;
  const parentType = blockTypeOf(ydoc, parentId);
  if (parentType === null) throw new UnknownBlockError(`Unknown block "${parentId}".`);
  const parentSpec = BLOCK_REGISTRY[parentType];
  if (!parentSpec.children) {
    // The remodeled page types used to carry children (the legacy form) — a
    // typed rejection: the nesting is the flat sequence's indent attr.
    if (parentSpec.legacyChildrenTypes !== undefined) {
      throw new InvalidOperationError(
        `Block "${parentId}" (type "${parentType}") no longer carries children: page content is a flat sequence — insert after it in the page sequence (the nesting is the indent attr).`
      );
    }
    throw new InvalidChildError(`Block type "${type}" is not allowed as a child of "${parentType}".`);
  }
  if (!parentSpec.childrenTypes?.includes(type)) {
    throw new InvalidChildError(`Block type "${type}" is not allowed as a child of "${parentType}".`);
  }

  if (type === "frame") {
    const frameErrors: ValidationError[] = [];
    validateFrameContextFor(explicitId ?? "new", attrs, parentType, frameErrors);
    if (frameErrors.length > 0) {
      throw new InvalidAttrsError(`Invalid attrs for block type "frame": ${formatValidationErrors(frameErrors)}`);
    }
  }

  const children = childrenOf(ydoc, parentId);
  if (children === null) {
    throw new InvalidOperationError(`Block "${parentId}" (type "${parentType}") has no children.`);
  }
  const childIds = parentSpec.sequence ? visibleOrder(ydoc, children) : children.toArray();
  let index = childIds.length;
  if (at?.after !== undefined) {
    const afterIndex = childIds.indexOf(at.after);
    if (afterIndex === -1) throw new DetachedBlockError(`Block "${at.after}" is not a child of "${parentId}".`);
    index = afterIndex + 1;
  }

  // The flat page model: the new block's indent must keep the
  // sequence's jump rule at its landing position.
  if (parentSpec.sequence) {
    const newIndent =
      tableAttrs !== undefined && isPlainObject(tableAttrs) && typeof tableAttrs.indent === "number"
        ? tableAttrs.indent
        : 0;
    const violation = indentJumpViolation(ydoc, childIds, index, newIndent);
    if (violation !== null) {
      throw new InvalidAttrsError(`Invalid attrs for block type "${type}": ${violation}.`);
    }
    // The displaced block (the one standing at the index before the
    // insert) gets the new block as its new predecessor: a new block with
    // a shallower indent would dangle the displaced deeper block (the TO
    // side of the jump rule) — rejected the same way.
    const displaced = childIds[index];
    if (displaced !== undefined) {
      const displacedIndent = indentOfBlock(ydoc, displaced);
      if (displacedIndent > newIndent + 1) {
        throw new InvalidAttrsError(
          `The block of type "${type}" cannot be inserted here: the displaced block's indent (${displacedIndent}) must not exceed the new block's indent (${newIndent}) by more than 1.`
        );
      }
    }
  }

  let cellColumnId: string | undefined;
  if (type === "table-cell") {
    const position = insertTableCellPosition(ydoc, parentId, childIds, at?.after, index);
    cellColumnId = position.columnId;
    index = position.index;
  }

  // The database's type-dependent column rules (the options presence, the
  // duplicate ids) are block-level invariants, not per-attribute rules: they
  // run on the post-insert block (an empty rows / rowOrder).
  if (type === "database") {
    assertValidDatabaseInsert(attrs);
  }

  const id = explicitId ?? generateId();
  // A reserved id (an Object.prototype key) would be lost on the JSON export
  // (the id-keyed-map trap): reject it at the boundary.
  if (isReservedId(id)) {
    throw new InvalidOperationError(
      `The block id "${id}" is reserved (it collides with Object.prototype) and cannot be used.`
    );
  }
  // The table's initial column ids: generated and checked BEFORE the first
  // write (a reserved id from a custom generator rejects the whole insert —
  // a mid-transaction throw would leave a partially written table behind).
  const initialColumnIds: string[] = [];
  if (type === "table") {
    for (let i = 0; i < initialCols; i += 1) {
      const columnId = generateId();
      assertGeneratedId(columnId, "column");
      initialColumnIds.push(columnId);
    }
  }
  localTransact(ydoc, () => {
    // The explicit id is idempotent: a peer's concurrent insert of the
    // same id (the deterministic tail paragraph) wins — the entry and the
    // order slot are written only when absent, so the race converges to
    // one block and one slot.
    const blocks = getBlocks(ydoc);
    if (!(blocks.get(id) instanceof Y.Map)) writeNewBlock(blocks, id, type, tableAttrs);
    if (!children.toArray().includes(id))
      children.insert(parentSpec.sequence ? rawIndex(ydoc, children, index) : index, [id]);
    // The owner parent (the single CRDT-resolved ownership stand): set on
    // the entry so a concurrent move/insert of the same id resolves to one
    // owner, not a duplicate reference.
    const blockMap = blocks.get(id);
    if (blockMap instanceof Y.Map) blockMap.set("parent", parentId);
    // The table's initial column set (the columnOrder): a fresh table starts
    // with one column (the column commands add/remove the rest). Idempotent
    // over the explicit-id race (only a fresh empty order is seeded) with
    // the pre-generated, pre-checked ids.
    if (type === "table" && blockMap instanceof Y.Map) {
      const columnOrder = blockMap.get("columnOrder");
      if (columnOrder instanceof Y.Array && columnOrder.length === 0) {
        columnOrder.push(initialColumnIds);
      }
      // Store explicit widths by column ID. An absent entry uses the default width.
      if (Array.isArray(callerWidths)) {
        columnIdsOf(columnOrder).forEach((columnId, i) => {
          const value: unknown = callerWidths[i];
          if (typeof value === "number" && Number.isFinite(value)) {
            writeWidthEntry(ydoc, id, blockMap, columnId, value);
          }
        });
      }
    }
    // Bind the new cell to the free column selected before the transaction.
    if (cellColumnId !== undefined && blockMap instanceof Y.Map) {
      let attrs = blockMap.get("attrs");
      if (!(attrs instanceof Y.Map)) {
        attrs = new Y.Map<unknown>();
        blockMap.set("attrs", attrs);
      }
      attrs.set("columnId", cellColumnId);
    }
    // The canvas element's explicit z-order index (dense 1..N, the order's
    // mirror): a new surface canvas element takes its position among the
    // canvas elements (the default insert at the end is max + 1, on top).
    if (parentType === "surface" && CANVAS_ZORDER_TYPES.has(type)) refreshSurfaceZIndex(ydoc, parentId);
  });
  return id;
}

export { insertBlock };
