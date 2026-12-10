/** The layout's read accessors + the fresh-doc construction: the blocks
 *  map, the root order, the root id (and the opened doc's id stand), the
 *  meta write, the local transact, and the empty-page layout. */
import * as Y from "yjs";

import { DocBlocksError, InvalidOperationError } from "../errors";
import type { AnyMap } from "./models";
import { localOriginOf } from "./origins";

/** The registered blocks map (throws on a broken layout). */
function getBlocks(ydoc: Y.Doc): AnyMap {
  const blocks = ydoc.getMap("blocks");
  if (!(blocks instanceof Y.Map)) {
    throw new DocBlocksError("docblocks: broken Yjs layout (the blocks map is missing)");
  }
  return blocks;
}

/** The registered root-order array: the root block's children (throws on a broken layout). */
function rootOrderOf(ydoc: Y.Doc): Y.Array<string> {
  const rootOrder = ydoc.getArray("rootOrder");
  if (!(rootOrder instanceof Y.Array)) {
    throw new DocBlocksError("docblocks: broken Yjs layout (the rootOrder array is missing)");
  }
  return rootOrder as Y.Array<string>;
}

/**
 * The doc id stands of the opened docs (`openDoc`), keyed by their Y.Doc.
 *
 * An opened doc starts with a completely unwritten Y.Doc: the state belongs
 * to the server, so writing the id locally would ride the sync bootstrap
 * into a phantom version of an unchanged document. The id the consumer
 * opened is therefore the doc's only identity until the first sync merges
 * the server's `meta.id` — the stand is a JS-side projection, never CRDT
 * data, and it stands superseded as soon as the CRDT carries an id.
 */
const docIdStands = new WeakMap<Y.Doc, string>();

/** Register the doc id stand of an opened (unwritten) doc. */
function setDocIdStand(ydoc: Y.Doc, id: string): void {
  docIdStands.set(ydoc, id);
}

/** The doc id stand of an opened doc; undefined for every other doc. */
function docIdStandOf(ydoc: Y.Doc): string | undefined {
  return docIdStands.get(ydoc);
}

/**
 * Reject a local write to an opened doc whose state has not arrived yet.
 *
 * The layout and the metadata of an opened document are the server's state,
 * and a write before it lands is a phantom edit of a document nobody
 * touched (the consumer's server persists any non-empty update). The doc
 * becomes writable the moment the CRDT carries the doc id.
 */
function assertOpenedStateArrived(ydoc: Y.Doc): void {
  if (!docIdStands.has(ydoc) || typeof ydoc.getMap("meta").get("id") === "string") return;
  throw new InvalidOperationError(
    "The document's state has not arrived yet: an opened doc (openDoc) is written over the state its sync session delivers, never before it."
  );
}

/** The root block's id: the document id, which keys the root entry in `blocks`. */
function rootBlockIdOf(ydoc: Y.Doc): string {
  const id = ydoc.getMap("meta").get("id");
  if (typeof id === "string") return id;
  const stand = docIdStands.get(ydoc);
  if (stand !== undefined) return stand;
  throw new DocBlocksError("docblocks: broken Yjs layout (the meta.id is missing)");
}

/**
 * Write the registered meta map on a fresh doc.
 *
 * The `attributes` record stands one nested Y.Map under
 * `meta.attributes`, written only when non-empty (absent / empty = the
 * field stands off — the writer's parity: an absent field is never written
 * as an empty record). The `attributesOrder` array (the record's keys'
 * display order) stands one Y.Array under `meta.attributesOrder`, written
 * the same way. A concurrent init of the record resolves as a
 * whole-record LWW (the meta map's last-writer-wins), so a doc's creation
 * stays server-coordinated.
 */
function writeMeta(
  ydoc: Y.Doc,
  id: string,
  title: string,
  createdAt: string,
  avatar?: string,
  attributes?: Record<string, unknown>,
  attributesOrder?: string[]
): void {
  const meta = ydoc.getMap("meta");
  meta.set("v", 1);
  meta.set("id", id);
  meta.set("title", new Y.Text(title));
  meta.set("createdAt", createdAt);
  meta.set("updatedAt", createdAt);
  // The avatar is optional: it stands only for a non-empty string (absent/empty = none).
  if (avatar !== undefined && avatar !== "") meta.set("avatar", avatar);
  if (attributes !== undefined && Object.keys(attributes).length > 0) {
    const attrs = new Y.Map<unknown>();
    for (const [key, value] of Object.entries(attributes)) {
      writeAttributeEntry(attrs, key, value);
    }
    meta.set("attributes", attrs);
  }
  if (attributesOrder !== undefined && attributesOrder.length > 0) {
    const order = new Y.Array<string>();
    order.push(attributesOrder);
    meta.set("attributesOrder", order);
  }
}

/**
 * The flat value write of the doc-attributes record: primitives stand as-is,
 * a list stands a Y.Array (the elements are cloned — no aliasing of
 * caller-owned values into the CRDT), and a plain object (the lenient
 * preservation of an unsupported value) stands a nested Y.Map.
 */
function writeAttributeEntry(map: Y.Map<unknown>, key: string, value: unknown): void {
  if (Array.isArray(value)) {
    const arr = new Y.Array<unknown>();
    for (const item of value) {
      arr.push(structuredClone(item));
    }
    map.set(key, arr);
    return;
  }
  if (value !== null && typeof value === "object") {
    const obj = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(value)) {
      obj.set(k, structuredClone(v));
    }
    map.set(key, obj);
    return;
  }
  map.set(key, value);
}

/**
 * Run `fn` in a local transaction and refresh the Yjs-only `meta.updatedAt`
 * bookkeeping field (every local transaction counts as a document change).
 * Nested calls join the outer transaction.
 */
function localTransact(ydoc: Y.Doc, fn: () => void, origin = localOriginOf(ydoc)): void {
  assertOpenedStateArrived(ydoc);
  ydoc.transact(() => {
    ydoc.getMap("meta").set("updatedAt", new Date().toISOString());
    fn();
  }, origin);
}

export {
  assertOpenedStateArrived,
  docIdStandOf,
  getBlocks,
  localTransact,
  rootBlockIdOf,
  rootOrderOf,
  setDocIdStand,
  writeMeta,
};
