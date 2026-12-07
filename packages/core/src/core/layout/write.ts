/** The layout's write path: the block write (the registry's fields), the
 *  parents' write, and the full-document write. The attr value write stands
 *  over ./write-value, the unknown-type block's stand over ./write-opaque. */
import * as Y from "yjs";

import { BLOCK_REGISTRY, isRegisteredBlockType } from "@docblocks-core/schema";
import type { Block, DocJSON, OpaqueBlock } from "@docblocks-core/schema";

import { markSetToAttrs } from "../text-model";
import { getBlocks, rootOrderOf, writeMeta } from "./layout";
import type { AnyMap, WritableBlock } from "./models";
import { loadOriginOf } from "./origins";
import { writeOpaqueBlock } from "./write-opaque";
import { isPlainObject, writeAttrValue, writeGeometry } from "./write-value";

/** The layout's own top-level keys (the spec-gated writers + the CRDT
 *  owner field): everything else on a block entry is additive data of a
 *  future minor and stands the generic as-is write (the cross-minor stand). */
const LAYOUT_BLOCK_KEYS = new Set([
  "type",
  "attrs",
  "geometry",
  "content",
  "children",
  "rows",
  "rowOrder",
  "columnOrder",
  "parent",
]);

/**
 * Write one block, creating only the fields its type has per the registry:
 * `attrs` when the type has attrs and at least one is set, `content` for
 * text types, `children` for container types (except root: its order is the
 * registered rootOrder array). Runs are written as given (no normalization
 * on write).
 */
function writeBlock(blocks: AnyMap, id: string, block: WritableBlock): void {
  const spec = BLOCK_REGISTRY[block.type];
  const yblock = new Y.Map<unknown>();
  yblock.set("type", block.type);

  // The attrs map is kept by reference: an unattached Y.Map cannot be read
  // back through yblock.get (the read lands before the attach), so the
  // type-specific branches below extend the local map instead. The table
  // stands its canonical (possibly empty) `columnWidths` Y.Map eagerly
  // (the TABLE branch below): creation, import and type change all allocate
  // it, so a concurrent first width lands as a per-key op of one shared map
  // struct (an on-demand map creation would orphan the loser's entries).
  // The empty map never materializes attrs in the JSON (the read stands its
  // absence — the widthless stand).
  const tableWidths = spec.columnOrder !== undefined;
  let attrs: Y.Map<unknown> | undefined;
  if (spec.attrs !== undefined && (tableWidths || isPlainObject(block.attrs))) {
    // Count present attrs here (not via Y.Map size): a not-yet-integrated map
    // reports size 0 until it is attached to the doc. The table's
    // columnWidths are skipped here: the canonical nested map stands in the
    // TABLE branch below, not as a generic attr value.
    const attrEntries = Object.entries(block.attrs ?? {}).filter(
      ([key, value]) => value !== undefined && !(tableWidths && key === "columnWidths")
    );
    if (attrEntries.length > 0 || tableWidths) {
      attrs = new Y.Map<unknown>();
      for (const [key, value] of attrEntries) writeAttrValue(attrs, key, value);
      yblock.set("attrs", attrs);
    }
  }

  // Canvas geometry: known coordinates numbers-only, additive fields as-is (writeGeometry).
  if (isPlainObject(block.geometry)) writeGeometry(yblock, block.geometry);

  // The text content is a single Y.Text written via applyDelta: each run is an
  // insert op carrying its marks as the character attributes. applyDelta (not a
  // sequential insert) avoids Yjs's attribute inheritance — a plain run after a
  // formatted one would otherwise inherit the format. Formatting never copies
  // text, so concurrent formatting/deletion keep the text intact. Empty runs are
  // skipped (a no-op insert); runs are written as given (no normalization).
  if (spec.content) {
    const text = new Y.Text();
    const delta = (block.content ?? [])
      .filter((run) => run.text !== "")
      .map((run) => {
        const attrs = markSetToAttrs(run.marks);
        return Object.keys(attrs).length > 0 ? { insert: run.text, attributes: attrs } : { insert: run.text };
      });
    if (delta.length > 0) text.applyDelta(delta);
    yblock.set("content", text);
  }

  // The root's order lives in the registered rootOrder array, so the root
  // entry carries no children field (entries stay single-authored).
  if (spec.children && block.type !== "root") {
    const children = new Y.Array<string>();
    for (const childId of block.children ?? []) children.push([childId]);
    yblock.set("children", children);
  }

  // Database: the rows (row id -> the single-authored cell map) and the
  // row order live on the block entry, like children.
  if (spec.rows) {
    const rows = new Y.Map<unknown>();
    for (const [rowId, cells] of Object.entries(block.rows ?? {})) {
      const row = new Y.Map<unknown>();
      for (const [colId, value] of Object.entries(cells)) writeAttrValue(row, colId, value);
      rows.set(rowId, row);
    }
    yblock.set("rows", rows);
    const rowOrder = new Y.Array<string>();
    for (const rowId of block.rowOrder ?? []) rowOrder.push([rowId]);
    yblock.set("rowOrder", rowOrder);
  }

  // Table: the column identities + order (the single source of the column set,
  // like the database's rowOrder). The tokens are the column ids (stable, in
  // the JSON), so the structure converges on sync.
  if (spec.columnOrder) {
    const columnOrder = new Y.Array<string>();
    for (const columnId of block.columnOrder ?? []) columnOrder.push([columnId]);
    yblock.set("columnOrder", columnOrder);

    // The canonical `attrs.columnWidths` Y.Map (columnId → width), allocated
    // eagerly (see the attrs stand above): the given positional JSON array
    // zips with columnOrder; the absent input stands the empty map (the
    // widthless stand). The positional number[] in the JSON is derived from
    // the map and the columnOrder at read time (an absent entry stands the
    // default width) — the JSON↔Yjs image is a documented derivation, the
    // same shape as the canvas zIndex (the stored form is per column, the
    // read form is positional). The import path never stands the legacy aux
    // mirror: the map is always allocated here, so no concurrent creation
    // can orphan these entries.
    const given = isPlainObject(block.attrs) ? (block.attrs as Record<string, unknown>).columnWidths : undefined;
    if (attrs !== undefined) {
      const widths = new Y.Map<unknown>();
      if (Array.isArray(given)) {
        (block.columnOrder ?? []).forEach((columnId, i) => {
          const value = given[i];
          if (typeof value === "number" && Number.isFinite(value)) widths.set(columnId, value);
        });
      }
      attrs.set("columnWidths", widths);
    }
  }

  // Additive top-level fields of a future minor on a KNOWN type: written
  // as-is (the generic storage semantics, the opaque writer's parity) so a
  // save keeps the data the engine does not know. The layout's own keys
  // stand their spec-gated writers; `parent` is the CRDT owner field
  // (`setParents` derives it — the JSON never carries it).
  for (const [key, value] of Object.entries(block)) {
    if (LAYOUT_BLOCK_KEYS.has(key)) continue;
    writeAttrValue(yblock, key, value);
  }

  blocks.set(id, yblock);
}

/**
 * Set the owner `parent` field on each non-root block, derived from the JSON
 * tree (a clean snapshot holds each block under exactly one container). The
 * field is a Yjs-layout-only owner stand (like `meta.updatedAt`): it never
 * reaches the JSON, but it is the single CRDT-resolved ownership source the
 * read and remove paths read (a concurrent move can leave the id in two
 * containers' arrays, the field keeps one owner).
 */
function setParents(json: DocJSON, blocks: Y.Map<unknown>): void {
  // `children` stands only on the container variants; read it through a
  // structural view so the discriminated union does not reject the access.
  // The cross-minor stand: an unknown-type (opaque) block is threaded like a
  // container (its children ids stand the owner field of its descendants).
  const childIdsOf = (block: Block | OpaqueBlock): readonly string[] =>
    (block as { children?: readonly string[] }).children ?? [];
  const setUnder = (parentId: string, block: Block | OpaqueBlock): void => {
    for (const childId of childIdsOf(block)) {
      const child = json.blocks[childId];
      if (child === undefined) continue; // dangling id (the lenient read drops it)
      const childMap = blocks.get(childId);
      if (childMap instanceof Y.Map) childMap.set("parent", parentId);
      setUnder(childId, child);
    }
  };
  const root = json.blocks[json.id];
  if (root !== undefined) setUnder(json.id, root);
}

/** Write a validated JSON document into a fresh doc (used by fromJSON). */
function writeDocument(ydoc: Y.Doc, json: DocJSON): void {
  ydoc.transact(() => {
    writeMeta(ydoc, json.id, json.title, json.createdAt, json.avatar, json.attributes, json.attributesOrder);
    const blocks = getBlocks(ydoc);
    const rootOrder = rootOrderOf(ydoc);
    for (const [id, block] of Object.entries(json.blocks)) {
      const writable = block as WritableBlock;
      // The root's children go to the registered rootOrder array, not the entry.
      if (writable.type === "root") {
        for (const childId of writable.children ?? []) rootOrder.push([childId]);
      }
      // The cross-minor stand: a known type stands the registry writer; an
      // unknown type (a future minor's data, the lenient load) is written as
      // opaque data (the fields as-is), so a save keeps it intact. The
      // membership check is the own-property stand: the reserved type key
      // (the Object.prototype name) stands unknown, never the registry's.
      if (isRegisteredBlockType(writable.type)) writeBlock(blocks, id, writable);
      else writeOpaqueBlock(blocks, id, block as OpaqueBlock);
    }
    setParents(json, blocks);
  }, loadOriginOf(ydoc));
}

/** Build a fresh doc holding only meta and the root block (empty page). */
function layoutDoc(
  id: string,
  title: string,
  createdAt: string,
  avatar?: string,
  attributes?: Record<string, unknown>
): Y.Doc {
  const ydoc = new Y.Doc();
  ydoc.transact(() => {
    writeMeta(ydoc, id, title, createdAt, avatar, attributes);
    writeBlock(getBlocks(ydoc), id, { type: "root" });
    // Create the registered (empty) root-order array in the same load step.
    rootOrderOf(ydoc);
  }, loadOriginOf(ydoc));
  return ydoc;
}

export { LAYOUT_BLOCK_KEYS, layoutDoc, writeBlock, writeDocument };
