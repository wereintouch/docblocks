/**
 * The block attribute/title/avatar write commands: updateBlock,
 * removeBlockAttr, setTitle, setAvatar. A command validates first (typed
 * errors, no silent no-ops) and then mutates in one transaction with the
 * local origin. The document-attribute commands (the setAttribute /
 * removeAttribute family) live in attrs-attributes and are re-exported
 * from this entry.
 */
import * as Y from "yjs";

import {
  BLOCK_REGISTRY,
  isSafeEmbedSrc,
  setOwn,
  validateBlockAttrs,
  validateCanvasBlock,
} from "@docblocks-core/schema";
import type { BlockAttrsPatch, ValidationError } from "@docblocks-core/schema";

import { InvalidAttrsError, UnknownBlockError, formatValidationErrors } from "../errors";
import { localTransact, writeAttrValue } from "../layout";
import { readBlock } from "../read";
import { assertValidDatabasePatch } from "./database";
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
import { clearWidthStore, widthStoreHas } from "./table/widths";

/** A plain array of numbers (the table's positional columnWidths). */
const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((element) => typeof element === "number");

/** Sets or overwrites the given attrs; other attrs stay, attrs are never removed. */
function updateBlock(ydoc: Y.Doc, id: string, patch: BlockAttrsPatch): void {
  const type = blockTypeOf(ydoc, id);
  if (type === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  if (BLOCK_REGISTRY[type].attrs === undefined) throw new InvalidAttrsError(`Block type "${type}" has no attributes.`);

  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return; // no-op

  // Validate the post-patch attrs as a whole (current attrs + patch) so the
  // registry rules and messages are reused as-is. The lenient stand (the
  // writer's hybrid posture): unknown keys (a future minor's
  // data over the live sync) stand preserved and un-rejected; a known
  // attr's value rules — incl. its enum — stand strict either way, so the
  // post-patch doc keeps the writer's invariants over the keys we own.
  const snapshot = readBlock(ydoc, id);
  const current = snapshot !== null && "attrs" in snapshot ? snapshot.attrs : undefined;
  const merged: Record<string, unknown> = {};
  // The open keys come from the snapshot / the caller's patch: the
  // reserved-key stand (the own data key, no prototype reassignment).
  for (const [key, value] of Object.entries(current ?? {})) setOwn(merged, key, value);
  for (const [key, value] of entries) setOwn(merged, key, value);
  // The writer's hybrid stand: the lenient posture over the
  // post-patch attrs (the live document's unknown keys / the future minor's
  // enum values stand preserved — the block stays editable over the live
  // sync), with the caller's patch keys strict (the caller owns the patch —
  // its unknown key or invalid value is a rejection).
  const errors = validateBlockAttrs(type, merged, true, new Set(entries.map(([key]) => key)));
  if (errors.length > 0) {
    throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${formatValidationErrors(errors)}`);
  }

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
    const columnIds = columnOrderOf(table, id)
      .toArray()
      .filter((value): value is string => typeof value === "string");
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

  // A canvas type's post-patch attrs must keep the block-level invariants
  // (the points tuples, the connector refs) — like the database's patch
  // check against its existing rows.
  if (type === "shape" || type === "connector") {
    const canvasErrors: ValidationError[] = [];
    validateCanvasBlock(type, { type, attrs: merged }, `blocks.${id}`, canvasErrors);
    if (canvasErrors.length > 0) {
      throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${formatValidationErrors(canvasErrors)}`);
    }
  }

  // The flat page model: a post-patch indent must keep the
  // sequence's jump rule (the validator enforces it at load; the commands
  // keep a live document valid too).
  if (merged.indent !== undefined) {
    const parent = findParent(ydoc, id);
    if (parent !== null && isPageSequence(ydoc, parent)) {
      const seq = childrenOf(ydoc, parent);
      const childIds = seq !== null ? seq.toArray() : [];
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

  localTransact(ydoc, () => {
    const block = getBlockMap(ydoc, id);
    if (block === null) return;
    const existing = block.get("attrs");
    const attrsMap = existing instanceof Y.Map ? existing : new Y.Map<unknown>();
    if (!(existing instanceof Y.Map)) block.set("attrs", attrsMap);
    for (const [key, value] of entries) {
      // The table's positional columnWidths stand identity-keyed in the
      // canonical nested map (the dual storage of ./table/widths).
      if (key === "columnWidths" && tableColumnIds !== null && isNumberArray(value)) {
        writeWidthsPatch(ydoc, id, block as Y.Map<unknown>, tableColumnIds, value);
        continue;
      }
      writeAttrValue(attrsMap, key, value);
    }
  });
}

/**
 * Removes one block attr (one transaction — one undo step, one wire
 * update): the key is deleted from the block's attrs map; the other
 * attrs stand. The table's `columnWidths` clear stands the width entries of
 * the canonical map (the container stays) and the aux entries, only when a
 * real entry exists (an empty eagerly allocated width map or an absent key
 * is the no-op stand — the `removeAttribute`'s parity). An unknown block
 * throws the typed `UnknownBlockError`, a type without attrs the typed
 * `InvalidAttrsError`; the post-removal attrs keep the registry's
 * invariants (a required attr's removal is a rejection — the
 * `updateBlock`'s writer's stand), and the `indent` removal over a page
 * sequence is rejected like the `updateBlock`'s outdent when the
 * following block would be stranded. The empty attrs' read stand is the
 * omitted `attrs` field (the empty map needs no cleanup).
 */
function removeBlockAttr(ydoc: Y.Doc, id: string, key: string): void {
  const type = blockTypeOf(ydoc, id);
  if (type === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  if (BLOCK_REGISTRY[type].attrs === undefined) {
    throw new InvalidAttrsError(`Block type "${type}" has no attributes.`);
  }
  const block = getBlockMap(ydoc, id);
  if (block === null) throw new UnknownBlockError(`Unknown block "${id}".`);
  const attrsMap = block.get("attrs");
  // The columnWidths removal stands only on a REAL entry (the widthless removal is a zero-update, zero-undo no-op).
  const widthsRemoval = type === "table" && key === "columnWidths";
  const widthsStand = widthsRemoval && widthStoreHas(ydoc, id, block as Y.Map<unknown>);
  const hasEntry = widthsRemoval ? widthsStand : attrsMap instanceof Y.Map && attrsMap.has(key);
  if (!hasEntry) return; // no-op

  // The post-removal attrs keep the writer's invariants: the registry's
  // rules (the required attr's removal is a rejection) + the canvas's
  // block-level invariants (the connector's refs, the shape's points)
  // over the post-removal stand — like the `updateBlock`'s post-patch
  // checks. The lenient posture stands over the record (the document's
  // own unknown keys are preserved; the removal owns no new key).
  const snapshot = readBlock(ydoc, id);
  const current = snapshot !== null && "attrs" in snapshot ? snapshot.attrs : undefined;
  const merged: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current ?? {})) {
    if (k !== key) setOwn(merged, k, v);
  }
  const errors = validateBlockAttrs(type, merged, true);
  if (errors.length > 0) {
    throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${formatValidationErrors(errors)}`);
  }
  if (type === "shape" || type === "connector") {
    const canvasErrors: ValidationError[] = [];
    validateCanvasBlock(type, { type, attrs: merged }, `blocks.${id}`, canvasErrors);
    if (canvasErrors.length > 0) {
      throw new InvalidAttrsError(`Invalid attrs for block "${id}": ${formatValidationErrors(canvasErrors)}`);
    }
  }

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
      const childIds = seq !== null ? seq.toArray() : [];
      assertNoOutdentStranding(ydoc, id, childIds, childIds.indexOf(id), 0);
    }
  }

  localTransact(ydoc, () => {
    if (widthsRemoval) {
      clearWidthStore(ydoc, id, block as Y.Map<unknown>);
      return;
    }
    (attrsMap as Y.Map<unknown>).delete(key);
  });
}

/** Replaces the whole document title. */
function setTitle(ydoc: Y.Doc, text: string): void {
  localTransact(ydoc, () => {
    const meta = ydoc.getMap("meta");
    const title = meta.get("title");
    if (title instanceof Y.Text) {
      title.delete(0, title.length);
      title.insert(0, text);
    } else {
      meta.set("title", new Y.Text(text));
    }
  });
}

/**
 * Sets the document's avatar (a short string / a few emoji). `null` and the
 * empty string clear it (the field stands off). A set of the current value
 * is the no-op stand (no write, no undo step, no wire update).
 */
function setAvatar(ydoc: Y.Doc, avatar: string | null): void {
  const next = avatar === null ? "" : avatar;
  const meta = ydoc.getMap("meta");
  const current = meta.get("avatar");
  const currentValue = typeof current === "string" ? current : "";
  if (currentValue === next) return;
  localTransact(ydoc, () => {
    if (next === "") {
      meta.delete("avatar");
    } else {
      meta.set("avatar", next);
    }
  });
}

export {
  assertAttributeKey,
  assertAttributeValue,
  removeAttribute,
  renameAttribute,
  reorderAttributes,
  setAttribute,
} from "./attrs-attributes";
export { removeBlockAttr, setAvatar, setTitle, updateBlock };
