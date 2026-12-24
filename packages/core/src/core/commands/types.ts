/**
 * The block type transition command: changeBlockType. A command validates
 * first (typed errors, no silent no-ops) and then mutates in one
 * transaction with the local origin.
 */
import * as Y from "yjs";

import {
  BLOCK_REGISTRY,
  isRegisteredBlockType,
  setOwn,
  validateBlockAttrs,
  validateCanvasBlock,
  validateFrameContextFor,
} from "@docblocks-core/schema";
import type { AttrsFor, BlockId, BlockType, ValidationError } from "@docblocks-core/schema";

import {
  InvalidAttrsError,
  InvalidChildError,
  InvalidOperationError,
  UnknownBlockError,
  UnknownBlockTypeError,
  formatValidationErrors,
} from "../errors";
import { localTransact, writeAttrValue } from "../layout";
import { bodyOf, markParagraphUsed, visibleOrder } from "../layout/converted-paragraph";
import { readBlock } from "../read";
import { assertValidDatabaseInsert } from "./database";
import { clearBlockStand } from "./legacy-attrs";
import { blockTypeOf, childrenOf, findParent, getBlockMap, indentJumpViolation } from "./structure";
import { assertGeneratedId } from "./table/common-values";
import { clearTableAux, createWidthsMap } from "./table/widths";
import { refreshSurfaceZIndex } from "./z-order";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Argument tuple of `changeBlockType`: the target's attrs are passed whole
 * (required ones included); they are optional only for types whose attrs
 * are all optional.
 */
type ChangeBlockTypeArgs<T extends BlockType> =
  undefined extends AttrsFor<T>
    ? [id: BlockId, type: T, attrs?: AttrsFor<T>]
    : [id: BlockId, type: T, attrs: AttrsFor<T>];

/**
 * Changes a block's type. The content must survive (both types carry it),
 * the children must fit the target's children rules, the new type must
 * fit the block's parent, and the post-change attrs must satisfy the
 * target's required attrs: the current attrs the target also declares are
 * carried over, the patch overrides them, and type-specific attrs are
 * dropped.
 */
function changeBlockType(
  ydoc: Y.Doc,
  generateId: (() => string) | undefined,
  id: string,
  type: BlockType,
  attrs: unknown
): void {
  const currentType = blockTypeOf(ydoc, id);
  if (currentType === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  if (currentType === "root") throw new InvalidOperationError("The root block's type cannot be changed.");
  if (!isRegisteredBlockType(type)) throw new UnknownBlockTypeError(`Unknown block type "${String(type)}".`);
  if (type === currentType) throw new InvalidOperationError(`Block "${id}" is already of type "${type}".`);

  const from = BLOCK_REGISTRY[currentType];
  const to = BLOCK_REGISTRY[type];

  // The text content must survive the transition: a contentful type never
  // becomes a contentless one (the runs would be lost) and vice versa the
  // new content array is created empty below.
  if (from.content && !to.content) {
    throw new InvalidOperationError(`Block type "${currentType}" cannot become "${type}" (the content would be lost).`);
  }

  // The children must fit the target: a container never becomes a leaf
  // (the subtree would be lost), and every current child must be an
  // allowed type of the target.
  const currentChildren = childrenOf(ydoc, id);
  const childIds = currentChildren !== null ? currentChildren.toArray() : [];
  if (childIds.length > 0) {
    if (!to.children) {
      throw new InvalidOperationError(`Block "${id}" has children; type "${type}" cannot have children.`);
    }
    for (const childId of childIds) {
      const childType = blockTypeOf(ydoc, childId);
      if (childType === null || !to.childrenTypes?.includes(childType)) {
        throw new InvalidOperationError(
          `Block "${childId}" (type "${childType ?? "?"}") is not allowed under type "${type}".`
        );
      }
    }
  }

  // The new type must fit the block's parent (the same rule insertBlock
  // enforces for the initial type).
  const parentId = findParent(ydoc, id);
  if (parentId === null) throw new InvalidOperationError(`Block "${id}" has no parent.`);
  const parentType = blockTypeOf(ydoc, parentId);
  const parentSpec = parentType === null ? null : BLOCK_REGISTRY[parentType];
  if (parentSpec === null || !parentSpec.children || !parentSpec.childrenTypes?.includes(type)) {
    throw new InvalidChildError(`Block type "${type}" is not allowed as a child of "${parentType ?? "?"}".`);
  }

  // The rows data must survive the transition like the content: a
  // rows-carrying block never becomes a rows-less one while it holds rows
  // (the rows would be lost) and vice versa fresh empty rows are created
  // below.
  if (!to.rows && from.rows) {
    const block = getBlockMap(ydoc, id);
    const rows = block !== null ? block.get("rows") : null;
    if (rows instanceof Y.Map && rows.size > 0) {
      throw new InvalidOperationError(`Block "${id}" has rows; type "${type}" cannot have rows.`);
    }
  }

  // The post-change attrs: the current attrs the target also declares
  // (the target spec is the whitelist — the own-property stand: a
  // prototype-key name is not a declared attr, it stands reset like the
  // rest of the type-specific attrs), overridden by the patch. The own
  // writes keep a hostile key out of the prototype's setters (the strict
  // validation sees the patch's keys and rejects them, like insertBlock).
  const snapshot = readBlock(ydoc, id);
  const currentAttrs = snapshot !== null && "attrs" in snapshot ? snapshot.attrs : undefined;
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(currentAttrs ?? {})) {
    if (to.attrs !== undefined && Object.hasOwn(to.attrs, key)) setOwn(merged, key, value);
  }
  for (const [key, value] of Object.entries(isPlainObject(attrs) ? attrs : {})) {
    if (value !== undefined) setOwn(merged, key, value);
  }
  if (to.attrs !== undefined) {
    const errors = validateBlockAttrs(type, merged);
    if (type === "frame" && parentType !== null) validateFrameContextFor(id, merged, parentType, errors);
    if (errors.length > 0) {
      throw new InvalidAttrsError(
        `Invalid attrs for type "${type}" on block "${id}": ${formatValidationErrors(errors)}`
      );
    }
  } else if (Object.keys(merged).length > 0) {
    throw new InvalidAttrsError(`Block type "${type}" has no attributes.`);
  }

  // The flat page model: the post-change indent must keep the sequence's
  // jump rule at the block's position (the position itself does not move).
  if (parentSpec.sequence === true) {
    const seq = childrenOf(ydoc, parentId);
    const childIds = seq !== null ? visibleOrder(ydoc, seq) : [];
    const newIndent = typeof merged.indent === "number" ? merged.indent : 0;
    const violation = indentJumpViolation(ydoc, childIds, childIds.indexOf(id), newIndent);
    if (violation !== null) {
      throw new InvalidAttrsError(`Invalid attrs for type "${type}" on block "${id}": ${violation}.`);
    }
  }

  // The block-level invariants the registry attrs spec does not express:
  // the database's column rules (the options presence, the duplicate ids)
  // and the canvas's block-level invariants (the points tuples, the
  // connector refs) — like insertBlock checks them on its post-insert attrs.
  if (type === "database") {
    assertValidDatabaseInsert(merged);
  }
  if (type === "shape" || type === "connector") {
    const canvasErrors: ValidationError[] = [];
    validateCanvasBlock(type, { type, attrs: merged }, `blocks.${id}`, canvasErrors);
    if (canvasErrors.length > 0) {
      throw new InvalidAttrsError(
        `Invalid attrs for type "${type}" on block "${id}": ${formatValidationErrors(canvasErrors)}`
      );
    }
  }

  // The table transition mints one column id per initial column: the ids
  // are generated and required BEFORE the first write (a missing generator
  // or a reserved id rejects the whole command with the document untouched
  // — a mid-transaction throw would leave a half-converted table behind).
  const initialColumnIds: string[] = [];
  if (to.columnOrder && !from.columnOrder) {
    if (generateId === undefined) {
      throw new InvalidOperationError(
        `Cannot change the block type to "table": creating the column set requires the document's id generator.`
      );
    }
    const patchWidths = Array.isArray(merged.columnWidths) ? merged.columnWidths : [];
    for (let i = 0; i < Math.max(1, patchWidths.length); i++) {
      const columnId = generateId();
      assertGeneratedId(columnId, "column");
      initialColumnIds.push(columnId);
    }
  }

  localTransact(ydoc, () => {
    const owner = getBlockMap(ydoc, id);
    if (owner === null) return;
    const block = bodyOf(ydoc, owner);
    markParagraphUsed(ydoc, block);
    if (block !== owner) owner.set("type", type);
    block.set("type", type);

    // Attrs are replaced whole: the old map is dropped, the merged set is
    // written (or the key deleted when the result is empty). The table's
    // positional columnWidths stand the identity-keyed canonical map below
    // (the generic writer would leave a positional Y.Array the read-time
    // derivation cannot see).
    if (Object.keys(merged).length > 0 || (to.columnOrder && !from.columnOrder)) {
      const attrsMap = new Y.Map<unknown>();
      for (const [key, value] of Object.entries(merged)) {
        if (key === "columnWidths") continue;
        writeAttrValue(attrsMap, key, value);
      }
      block.set("attrs", attrsMap);
    } else {
      block.delete("attrs");
    }

    // The legacy stand's residue dies with the replaced attrs: the merged
    // set above already carries the fallback values into the new container
    // (the target's declared attrs), so a stale stand would only resurrect
    // the dropped type-specific attrs over the new type (the same-id
    // recreation stands a new identity — the sweep keeps the reload's
    // fallback clean).
    clearBlockStand(ydoc, block);

    // The content (the single Y.Text) survives the transition (both types
    // carry it) or is created empty for a contentless -> contentful step.
    if (to.content && !from.content) block.set("content", new Y.Text());

    // The children array is created for a leaf -> container step and
    // deleted for a container -> leaf step (rejected above when non-empty).
    if (to.children && !from.children) block.set("children", new Y.Array<string>());
    if (!to.children && from.children) block.delete("children");

    // The rows data is created fresh for a rows-less -> rows step and
    // deleted for a rows -> rows-less step (rejected above when non-empty).
    if (to.rows && !from.rows) {
      block.set("rows", new Y.Map<unknown>());
      block.set("rowOrder", new Y.Array<string>());
    }
    if (!to.rows && from.rows) {
      block.delete("rows");
      block.delete("rowOrder");
    }

    // The columnOrder is created fresh for a columnOrder-less -> columnOrder
    // step and deleted for a columnOrder -> columnOrder-less step (the table
    // -> paragraph conversion drops the column set), like rows/rowOrder. The
    // canonical (possibly empty) widths map is allocated alongside it (an
    // empty map stands the attribute's absence): the patch's columnWidths,
    // if any, stand identity-keyed in it (the initial column count is
    // merged.columnWidths' length when the patch carries it, one column
    // otherwise; an absent entry stands the default width at read time).
    if (to.columnOrder && !from.columnOrder) {
      const columnOrder = new Y.Array<string>();
      for (const columnId of initialColumnIds) columnOrder.push([columnId]);
      block.set("columnOrder", columnOrder);
      // Count the plain entries, not the map's size: an unattached Y.Map
      // reports size 0 until it is integrated into the doc.
      const patchWidths = Array.isArray(merged.columnWidths) ? merged.columnWidths : [];
      const widthEntries: Array<[string, number]> = [];
      initialColumnIds.forEach((columnId, i) => {
        const value = patchWidths[i];
        if (typeof value === "number" && Number.isFinite(value)) widthEntries.push([columnId, value]);
      });
      const widths = createWidthsMap(widthEntries);
      const attrs = block.get("attrs");
      if (attrs instanceof Y.Map) attrs.set("columnWidths", widths);
      else {
        const fresh = new Y.Map<unknown>();
        fresh.set("columnWidths", widths);
        block.set("attrs", fresh);
      }
    }
    if (!to.columnOrder && from.columnOrder) {
      // The aux mirror entries die with the column set (the canonical map
      // rides the attrs replacement above; a stale aux entry would otherwise
      // outlive the table it keyed).
      const columnOrder = block.get("columnOrder");
      const columnIds =
        columnOrder instanceof Y.Array
          ? columnOrder.toArray().filter((value): value is string => typeof value === "string")
          : [];
      clearTableAux(ydoc, id, columnIds);
      block.delete("columnOrder");
    }

    // The surface's z-order (the dense zIndex over the canvas elements) must
    // stay consistent with the transition: the block leaves the index (the
    // attrs are replaced whole — the zIndex falls out) or enters it (the
    // index stands at the block's array position — the paint's stand).
    if (parentType === "surface") refreshSurfaceZIndex(ydoc, parentId);
  });
}

export { changeBlockType };
export type { ChangeBlockTypeArgs };
