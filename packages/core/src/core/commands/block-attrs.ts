/**
 * Block attribute commands validate the resulting state before opening a
 * transaction. Changing a cell span cannot move or delete neighboring cells.
 */
import * as Y from "yjs";

import {
  BLOCK_REGISTRY,
  isSafeEmbedSrc,
  setOwn,
  validateBlockAttrs,
  validateCanvasBlock,
  validateFrameContextFor,
} from "@docblocks-core/schema";
import type { BlockAttrsPatch, BlockType } from "@docblocks-core/schema";

import { InvalidAttrsError, UnknownBlockError, formatValidationErrors } from "../errors";
import { columnIdsOf, localTransact } from "../layout";
import { bodyOf, markParagraphUsed, visibleOrder } from "../layout/converted-paragraph";
import { readBlock } from "../read";
import { assertValidDatabasePatch } from "./database";
import { attrStandHas, removeAttrStand, writeAttrStand } from "./legacy-attrs";
import {
  assertNoOutdentStranding,
  blockTypeOf,
  childrenOf,
  findParent,
  getBlockMap,
  indentJumpViolation,
  isPageSequence,
} from "./structure";
import { assertValidCellColumnBinding, columnOrderOf, writeWidthsPatch } from "./table/common";
import { assertValidSpanProjection } from "./table/span-patch";
import { clearWidthStore, widthStoreHas } from "./table/widths";

/** A plain array of numbers (the table's positional columnWidths). */
const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((element) => typeof element === "number");

/** The merged region's span keys (the structural stand checked over the projected grid by ./table/span-patch). */
const SPAN_KEYS = new Set(["colspan", "rowspan"]);

function assertValidEditedAttrs(
  ydoc: Y.Doc,
  id: string,
  type: BlockType,
  attrs: Record<string, unknown>,
  strictKeys?: ReadonlySet<string>,
  previousAttrs?: unknown
): void {
  const errors = validateBlockAttrs(type, attrs, true, strictKeys, previousAttrs);
  if (type === "frame") {
    const parent = findParent(ydoc, id);
    const parentType = parent === null ? null : blockTypeOf(ydoc, parent);
    if (parentType !== null) validateFrameContextFor(id, attrs, parentType, errors);
  } else if (errors.length === 0 && (type === "shape" || type === "connector")) {
    validateCanvasBlock(type, { type, attrs }, `blocks.${id}`, errors);
  }
  if (errors.length > 0) {
    throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${formatValidationErrors(errors)}`);
  }
}

/** Sets or overwrites the given attrs; other attrs stand, attrs are never removed. */
function updateBlock(ydoc: Y.Doc, id: string, patch: BlockAttrsPatch): void {
  const write = prepareBlockAttrs(ydoc, id, patch);
  if (write) localTransact(ydoc, write);
}

function prepareBlockAttrs(ydoc: Y.Doc, id: string, patch: BlockAttrsPatch): (() => void) | undefined {
  const type = blockTypeOf(ydoc, id);
  if (type === null) throw new UnknownBlockError(`Unknown block "${id}".`);

  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return; // no-op
  if (BLOCK_REGISTRY[type].attrs === undefined) throw new InvalidAttrsError(`Block type "${type}" has no attributes.`);

  // The merged region's span is a structural change: the generic patch is
  // admitted only over the projected grid that stays valid (below) — the
  // merge / split commands stand the change that also drops the covered
  // cells (they run the structural drop in the same transaction).
  const spanTouched = type === "table-cell" && entries.some(([key]) => SPAN_KEYS.has(key));

  // Validate the post-patch attrs as a whole (current attrs + patch) so the
  // registry rules and messages are reused as-is. The current attrs stand the
  // legacy stand's fallback (the snapshot read merges it), so a fallback-
  // only value still feeds the post-patch checks. The lenient stand (the
  // writer's hybrid posture): unknown keys (a future minor's data over the
  // live sync) stand preserved and un-rejected; a known attr's value rules —
  // incl. its enum — stand strict either way. The caller's patch keys stand
  // strict (the caller owns the patch — its unknown key or invalid value is a
  // rejection).
  const snapshot = readBlock(ydoc, id);
  const current = snapshot !== null && "attrs" in snapshot ? snapshot.attrs : undefined;
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(current ?? {})) setOwn(merged, key, value);
  for (const [key, value] of entries) setOwn(merged, key, value);
  assertValidEditedAttrs(ydoc, id, type, merged, new Set(entries.map(([key]) => key)), current);

  if (spanTouched) assertValidSpanProjection(ydoc, id, merged);

  // The embed's kind x src cross-field rule over the post-patch attrs (the
  // unsafe scheme stands the XSS over the consumer's sandbox grant / the
  // phishing surface).
  if (type === "embed" && typeof merged.src === "string") {
    const kind = typeof merged.kind === "string" ? merged.kind : "iframe";
    if (!isSafeEmbedSrc(kind, merged.src)) {
      throw new InvalidAttrsError(
        `Invalid attrs for block "${id}": the src is not a safe URL for kind "${kind}" (absolute http/https only; the html kind stands the data:text/html snippet additionally).`
      );
    }
  }

  // The table's positional columnWidths must mirror the column set (one
  // width per column — the strict validator's rule at load; the command
  // keeps the live document valid too). The ids stand for the identity-keyed
  // write below.
  let tableColumnIds: string[] | null = null;
  if (type === "table" && patch.columnWidths !== undefined) {
    const table = getBlockMap(ydoc, id);
    if (table === null) throw new UnknownBlockError(`Unknown block "${id}".`);
    const columnIds = columnIdsOf(columnOrderOf(table, id));
    if (patch.columnWidths.length !== columnIds.length) {
      throw new InvalidAttrsError(
        `Invalid attrs for block "${id}": the table's columnWidths must hold exactly ${columnIds.length} width(s); found ${patch.columnWidths.length}.`
      );
    }
    tableColumnIds = columnIds;
  }

  // A database's post-patch columns must keep the strict invariants against
  // the existing rows (like a table's cols against its row cell counts);
  // a post-patch `tableId` (the external form) must keep them too — the
  // inline form's columns cannot stand next to the reference.
  if (type === "database" && (patch.columns !== undefined || patch.tableId !== undefined)) {
    assertValidDatabasePatch(snapshot, merged, id);
  }

  // The table cell's column binding is a doc-level invariant (the cell's
  // columnId stands the column at its position in the table's columnOrder —
  // the strict validator's rule): the generic attr's write keeps the live
  // document valid over it, like the database's patch check above.
  if (type === "table-cell" && patch.columnId !== undefined) {
    assertValidCellColumnBinding(ydoc, id, merged.columnId);
  }

  // The flat page model: a post-patch indent must keep the
  // sequence's jump rule (the validator enforces it at load; the commands
  // keep a live document valid too).
  if (merged.indent !== undefined) {
    const parent = findParent(ydoc, id);
    if (parent !== null && isPageSequence(ydoc, parent)) {
      const seq = childrenOf(ydoc, parent);
      const childIds = seq !== null ? visibleOrder(ydoc, seq) : [];
      const index = childIds.indexOf(id);
      const newIndent = merged.indent as number;
      const violation = indentJumpViolation(ydoc, childIds, index, newIndent);
      if (violation !== null) {
        throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${violation}.`);
      }
      // The TO side: a lowered indent can dangle the next block (its
      // predecessor just got shallower) — the moveBlock / insertBlock
      // TO-side strandings' parity.
      assertNoOutdentStranding(ydoc, id, childIds, index, newIndent);
    }
  }

  return () => {
    const owner = getBlockMap(ydoc, id);
    if (owner === null) return;
    const block = bodyOf(ydoc, owner);
    markParagraphUsed(ydoc, block);
    for (const [key, value] of entries) {
      // Positional widths are stored by column identity.
      if (key === "columnWidths" && tableColumnIds !== null && isNumberArray(value)) {
        writeWidthsPatch(ydoc, id, block as Y.Map<unknown>, tableColumnIds, value);
        continue;
      }
      writeAttrStand(ydoc, id, block as Y.Map<unknown>, key, value);
    }
  };
}

/**
 * Removes one block attr (one transaction — one undo step, one wire update):
 * the key is deleted from the canonical attrs map and the aux entry goes with
 * it (no stale fallback stands); the other attrs stand. The table's
 * `columnWidths` clear stands the width entries of the canonical map (the
 * container stays) and the aux entries, only when a real entry exists (an
 * empty eagerly allocated width map or an absent key is the no-op stand — the
 * `removeAttribute`'s parity). An unknown block throws the typed
 * `UnknownBlockError`, a type without attrs the typed `InvalidAttrsError`;
 * the post-removal attrs keep the registry's invariants (a required attr's
 * removal is a rejection — the `updateBlock`'s writer's stand), and the
 * `indent` removal over a page sequence is rejected like the `updateBlock`'s
 * outdent when the following block would be stranded. The empty attrs' read
 * stand is the omitted `attrs` field (the empty map needs no cleanup).
 */
function removeBlockAttr(ydoc: Y.Doc, id: string, key: string): void {
  const type = blockTypeOf(ydoc, id);
  if (type === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  if (BLOCK_REGISTRY[type].attrs === undefined) {
    throw new InvalidAttrsError(`Block type "${type}" has no attributes.`);
  }
  const owner = getBlockMap(ydoc, id);
  if (owner === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  const block = bodyOf(ydoc, owner);
  // The columnWidths removal stands only on a REAL entry (the widthless
  // removal is a zero-update, zero-undo no-op); the other keys stand the
  // canonical OR the aux entry (the legacy stand's no-op guard).
  const widthsRemoval = type === "table" && key === "columnWidths";
  const widthsStand = widthsRemoval && widthStoreHas(ydoc, id, block as Y.Map<unknown>);
  const hasEntry = widthsRemoval ? widthsStand : attrStandHas(ydoc, block as Y.Map<unknown>, key);
  if (!hasEntry) return; // no-op

  // The post-removal attrs keep the writer's invariants: the registry's
  // rules (the required attr's removal is a rejection) + the canvas's
  // block-level invariants (the connector's refs, the shape's points) over
  // the post-removal stand — like the `updateBlock`'s post-patch checks. The
  // lenient posture stands over the record (the document's own unknown keys
  // are preserved; the removal owns no new key). The stand's fallback stands
  // in the snapshot (the fallback-only value feeds the checks).
  const snapshot = readBlock(ydoc, id);
  const current = snapshot !== null && "attrs" in snapshot ? snapshot.attrs : undefined;
  const merged: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current ?? {})) {
    if (k !== key) setOwn(merged, k, v);
  }
  assertValidEditedAttrs(ydoc, id, type, merged);

  if (type === "table-cell" && SPAN_KEYS.has(key)) assertValidSpanProjection(ydoc, id, merged);

  // The post-removal doc-level invariants (the `updateBlock`'s writer's
  // stand): the table cell's `columnId` removal over a full row must keep
  // the cell's column (the binding's stand); the database's `columns` /
  // `tableId` removal must keep the strict invariants against the existing
  // rows (the orphaned row values' stand).
  if (type === "table-cell" && key === "columnId") {
    assertValidCellColumnBinding(ydoc, id, undefined);
  }
  if (type === "database" && (key === "columns" || key === "tableId")) {
    assertValidDatabasePatch(snapshot, merged, id);
  }

  // The flat page model: removing `indent` outdents the block to 0 — the
  // same TO-side hazard as the `updateBlock`'s outdent (the next block's
  // predecessor just got shallower). The FROM side (the block's own
  // indent 0) never violates the jump rule, so only the TO side stands.
  if (key === "indent") {
    const parent = findParent(ydoc, id);
    if (parent !== null && isPageSequence(ydoc, parent)) {
      const seq = childrenOf(ydoc, parent);
      const childIds = seq !== null ? visibleOrder(ydoc, seq) : [];
      assertNoOutdentStranding(ydoc, id, childIds, childIds.indexOf(id), 0);
    }
  }

  localTransact(ydoc, () => {
    if (widthsRemoval) {
      clearWidthStore(ydoc, id, block as Y.Map<unknown>);
      return;
    }
    markParagraphUsed(ydoc, block);
    removeAttrStand(ydoc, block as Y.Map<unknown>, key);
  });
}

export { prepareBlockAttrs, removeBlockAttr, updateBlock };
