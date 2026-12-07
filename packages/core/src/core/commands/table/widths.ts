/**
 * The table's column-width storage: the canonical nested
 * `attrs.columnWidths` Y.Map (columnId → width), eagerly allocated on
 * table creation, import and type change (an empty map stands the
 * attribute's absence — the widthless stand — and never materializes
 * attrs in the JSON).
 *
 * Legacy compatibility: saved bytes may predate the map (a table with no
 * `columnWidths` under attrs at all). A concurrent creation of a nested
 * map orphans the loser's entries, so a mapless table stands through a
 * shared top-level aux map (`tableWidths`): its width entries live under
 * JSON-tuple keys (`JSON.stringify([tableId, columnId])` — an id may carry
 * any character, ':' included, so a naive join collides on an exact get),
 * and a one-element marker key (`JSON.stringify([tableId])`) stands the
 * table's legacy stand so later writes on the same fork keep feeding the
 * mirror even after the fork's own map won locally (a canonical-only write
 * on the loser's struct would die on the exchange). Such a table writes
 * the marker, the aux entry AND the canonical mirror in one transaction;
 * the canonical map is authoritative where it stands an entry, the aux
 * entry the fallback for the columns a lost concurrent map creation
 * orphaned.
 *
 * A table whose canonical map stands (every table created, imported or
 * type-changed by this version) uses the canonical map ALONE: no aux write
 * (no overhead) and no aux read — a stale aux entry can never resurrect a
 * width an old client removed (an old client deletes the canonical
 * storage only). The aux path is the mapless table's only.
 *
 * The invariant the commands keep over the aux path: a width write stands
 * the marker, the canonical entry and the aux entry in one transaction, and
 * a removal deletes the canonical entry and the aux entry together (no
 * stale aux entry can resurrect over a cleared canonical entry; one
 * command is one undo step over both).
 *
 * These helpers run inside the caller's transaction; none of them opens
 * a transaction of its own. They are plain (no core imports) so the
 * layout writer and the reader can share them without a cycle.
 */
import * as Y from "yjs";

/** The shared top-level aux map's registered name (Yjs-layout-only, never exported). */
const WIDTHS_AUX_NAME = "tableWidths";

/** The aux map's entry key of one column's width: the strict JSON tuple (no join collision across ids carrying separators). */
function auxWidthKey(tableId: string, columnId: string): string {
  return JSON.stringify([tableId, columnId]);
}

/** The aux map's key of a table's legacy marker: a one-element tuple (never a width key's shape). */
function auxMarkerKey(tableId: string): string {
  return JSON.stringify([tableId]);
}

/**
 * Parses an aux map key off untrusted sync data: the strict two-string
 * tuple or null (a marker key, non-JSON, or any other shape stands null —
 * the wire dictates nothing about a key's look).
 */
function parseAuxWidthKey(key: unknown): [string, string] | null {
  if (typeof key !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [first, second] = parsed as unknown[];
    return typeof first === "string" && typeof second === "string" ? [first, second] : null;
  } catch {
    return null;
  }
}

/**
 * The doc's shared width aux map. Access goes through `ydoc.getMap` on
 * every path (read, write, sweep): a decoded snapshot registers the top-level
 * name as a bare placeholder type until `getMap` converts it (a `share.get`
 * read misses the placeholder's content), and an entry-less map has no wire
 * presence — `getMap` on a name the doc never wrote stands zero updates and
 * zero encoded bytes, so the read paths stay side-effect free on the wire.
 */
function widthsAuxMap(ydoc: Y.Doc): Y.Map<unknown> {
  return ydoc.getMap(WIDTHS_AUX_NAME);
}

/** The table's canonical nested `columnWidths` Y.Map (null when absent). */
function widthsMapOf(table: Y.Map<unknown>): Y.Map<unknown> | null {
  const attrs = table.get("attrs");
  if (!(attrs instanceof Y.Map)) return null;
  const widths = (attrs as Y.Map<unknown>).get("columnWidths");
  return widths instanceof Y.Map ? (widths as Y.Map<unknown>) : null;
}

/** Builds a detached widths map from (columnId, width) pairs (the unattached write paths). */
function createWidthsMap(entries: ReadonlyArray<readonly [string, number]>): Y.Map<unknown> {
  const widths = new Y.Map<unknown>();
  for (const [columnId, width] of entries) widths.set(columnId, width);
  return widths;
}

/**
 * The canonical widths map of an attached table, allocated on demand
 * (the legacy stand: a write to a table whose map was never created).
 * The attrs map is created when the table stands none.
 */
function ensureWidthsMap(table: Y.Map<unknown>): Y.Map<unknown> {
  const existing = widthsMapOf(table);
  if (existing !== null) return existing;
  const widths = new Y.Map<unknown>();
  const attrs = table.get("attrs");
  if (attrs instanceof Y.Map) {
    (attrs as Y.Map<unknown>).set("columnWidths", widths);
  } else {
    const fresh = new Y.Map<unknown>();
    fresh.set("columnWidths", widths);
    table.set("attrs", fresh);
  }
  return widths;
}

/**
 * Whether the table stands the legacy aux path: its canonical map is
 * absent (saved bytes that predate it), or its one-element marker stands
 * (a fork whose own map creation lost the merge race — its later writes
 * must keep feeding the mirror or a width set after the exchange would
 * stand canonical-only and die on the loser's struct).
 */
function usesLegacyAux(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>): boolean {
  if (widthsMapOf(table) === null) return true;
  return widthsAuxMap(ydoc).has(auxMarkerKey(tableId));
}

/**
 * The stored (explicit) width of one column: the canonical map first
 * (authoritative where it stands an entry), the aux entry as the legacy
 * fallback on the aux path only (null when neither stands one — the
 * default width stands at read time). An eagerly mapped table reads the
 * canonical storage alone: no stale fallback can stand over an old
 * client's removal.
 */
function readWidthEntry(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>, columnId: string): number | null {
  const canonical = widthsMapOf(table)?.get(columnId);
  if (typeof canonical === "number" && Number.isFinite(canonical)) return canonical;
  if (!usesLegacyAux(ydoc, tableId, table)) return null;
  const aux = widthsAuxMap(ydoc).get(auxWidthKey(tableId, columnId));
  return typeof aux === "number" && Number.isFinite(aux) ? aux : null;
}

/**
 * Writes one column's width. The aux path (a mapless table or a marked
 * fork) stands the marker, the canonical mirror and the aux entry in this
 * transaction; an eagerly mapped table stands the canonical entry alone.
 */
function writeWidthEntry(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>, columnId: string, width: number): void {
  if (usesLegacyAux(ydoc, tableId, table)) {
    const aux = widthsAuxMap(ydoc);
    aux.set(auxMarkerKey(tableId), 1);
    ensureWidthsMap(table).set(columnId, width);
    aux.set(auxWidthKey(tableId, columnId), width);
    return;
  }
  ensureWidthsMap(table).set(columnId, width);
}

/** Removes one column's width (the aux entry goes with it on the aux path — no stale fallback stands). */
function deleteWidthEntry(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>, columnId: string): void {
  widthsMapOf(table)?.delete(columnId);
  if (usesLegacyAux(ydoc, tableId, table)) widthsAuxMap(ydoc).delete(auxWidthKey(tableId, columnId));
}

/**
 * Writes the table's positional `columnWidths` patch (one entry per
 * `columnOrder` id) through the dual storage. The generic attr writer
 * must not run for this key: a positional Y.Array under attrs would stand
 * a form the read-time derivation cannot see.
 */
function writeWidthsPatch(
  ydoc: Y.Doc,
  tableId: string,
  table: Y.Map<unknown>,
  columnIds: readonly string[],
  widths: readonly number[]
): void {
  columnIds.forEach((columnId, i) => {
    const value = widths[i];
    if (typeof value === "number" && Number.isFinite(value)) writeWidthEntry(ydoc, tableId, table, columnId, value);
  });
}

/**
 * Whether the table's width storage stands a REAL entry: a canonical
 * entry or an aux entry of one of its columns (the `removeBlockAttr`'s
 * no-op guard — an empty eagerly allocated map stands nothing, so a
 * widthless table's removal is a zero-update, zero-undo no-op).
 */
function widthStoreHas(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>): boolean {
  const widths = widthsMapOf(table);
  if (widths !== null && widths.size > 0) return true;
  const aux = widthsAuxMap(ydoc);
  return tableColumnIdsOf(table).some((columnId) => aux.has(auxWidthKey(tableId, columnId)));
}

/**
 * Clears the table's width ENTRIES: every canonical entry (the map itself
 * stands — keeping the container reachable means a concurrent width set
 * into it is never orphaned by the clear) and every aux entry of its
 * columns (the `removeBlockAttr`'s stand; one transaction, one undo step).
 * The legacy marker stands: a cleared legacy table keeps its aux routing.
 */
function clearWidthStore(ydoc: Y.Doc, tableId: string, table: Y.Map<unknown>): void {
  const widths = widthsMapOf(table);
  if (widths !== null) for (const columnId of [...widths.keys()]) widths.delete(columnId);
  const aux = widthsAuxMap(ydoc);
  for (const columnId of tableColumnIdsOf(table)) aux.delete(auxWidthKey(tableId, columnId));
}

/**
 * Drops the aux entries and the legacy marker of a table's columns (the
 * conversion / removal stand: the aux data is Yjs-layout-only residue keyed
 * by ids that die with the table). The canonical map rides the attrs
 * replacement (or the block's removal) and needs no sweep here.
 */
function clearTableAux(ydoc: Y.Doc, tableId: string, columnIds: readonly string[]): void {
  const aux = widthsAuxMap(ydoc);
  aux.delete(auxMarkerKey(tableId));
  for (const columnId of columnIds) aux.delete(auxWidthKey(tableId, columnId));
}

/**
 * The table's column ids (from the columnOrder; empty for an absent /
 * corrupt order — the commands' own typed errors stand over it).
 */
function tableColumnIdsOf(table: Y.Map<unknown>): string[] {
  const columnOrder = table.get("columnOrder");
  return columnOrder instanceof Y.Array
    ? columnOrder.toArray().filter((value): value is string => typeof value === "string")
    : [];
}

export {
  WIDTHS_AUX_NAME,
  clearTableAux,
  clearWidthStore,
  createWidthsMap,
  deleteWidthEntry,
  parseAuxWidthKey,
  readWidthEntry,
  tableColumnIdsOf,
  widthStoreHas,
  widthsMapOf,
  writeWidthEntry,
  writeWidthsPatch,
};
