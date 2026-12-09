/** Mapless legacy blocks mirror attrs in an identity-keyed auxiliary map.
 * The winning canonical map owns every key it has seen, including deletions;
 * the auxiliary map only recovers keys orphaned by a concurrent map creation.
 * Writes run inside the caller's transaction. */
import * as Y from "yjs";

import { writeAttrValue } from "../layout";

/** The shared top-level aux map's registered name (Yjs-layout-only, never exported). */
const LEGACY_ATTRS_AUX_NAME = "legacyAttrs";

/** The block's immutable identity (the holding item's client + clock), null for a detached map. */
function blockIdentityOf(block: Y.Map<unknown>): [number, number] | null {
  const item = block._item;
  if (item === null) return null;
  return [item.id.client, item.id.clock];
}

/** The aux map's marker key: the two-element identity tuple (never an entry's shape). */
function auxMarkerKey(identity: [number, number]): string {
  return JSON.stringify(identity);
}

/** The aux map's entry key of one attr: the identity tuple + the attr key (a strict JSON tuple — an id or a key may carry any character). */
function auxEntryKey(identity: [number, number], attrKey: string): string {
  return JSON.stringify([identity[0], identity[1], attrKey]);
}

/** A parsed aux key: the marker or one attr entry; anything else stands null (the wire dictates nothing about a key's look). */
type StandKey =
  { kind: "marker"; identity: [number, number] } | { kind: "entry"; identity: [number, number]; attrKey: string };

const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

function parseStandKey(key: unknown): StandKey | null {
  if (typeof key !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed)) return null;
    if (parsed.length === 2 && isNonNegativeInt(parsed[0]) && isNonNegativeInt(parsed[1])) {
      return { kind: "marker", identity: [parsed[0], parsed[1]] };
    }
    if (
      parsed.length === 3 &&
      isNonNegativeInt(parsed[0]) &&
      isNonNegativeInt(parsed[1]) &&
      typeof parsed[2] === "string"
    ) {
      return { kind: "entry", identity: [parsed[0], parsed[1]], attrKey: parsed[2] };
    }
    return null;
  } catch {
    return null;
  }
}

function identityEquals(a: [number, number], b: [number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/**
 * The doc's shared attrs aux map. Access goes through `ydoc.getMap` on every
 * path (read, write, sweep): a decoded snapshot registers the top-level name
 * as a bare placeholder until `getMap` converts it, and an entry-less map has
 * no wire presence (zero updates, zero encoded bytes) — the read paths stay
 * side-effect free on the wire.
 */
function legacyAttrsAuxMap(ydoc: Y.Doc): Y.Map<unknown> {
  return ydoc.getMap(LEGACY_ATTRS_AUX_NAME);
}

/** The block's canonical nested attrs Y.Map (null when absent). */
function attrsContainerOf(block: Y.Map<unknown>): Y.Map<unknown> | null {
  const attrs = block.get("attrs");
  return attrs instanceof Y.Map ? (attrs as Y.Map<unknown>) : null;
}

/**
 * Whether the block stands the legacy aux path: its canonical map is absent
 * (saved bytes that predate it), or its marker stands (a fork whose own
 * container creation lost the merge race — its later writes must keep feeding
 * the mirror or a write after the exchange would stand canonical-only and die
 * on the loser's struct).
 */
function usesLegacyStand(ydoc: Y.Doc, block: Y.Map<unknown>): boolean {
  if (attrsContainerOf(block) === null) return blockIdentityOf(block) !== null;
  const identity = blockIdentityOf(block);
  return identity !== null && legacyAttrsAuxMap(ydoc).has(auxMarkerKey(identity));
}

/**
 * The canonical attrs container of an attached block, allocated on demand
 * (the legacy stand: a write to a block whose container was never created —
 * the mirror the old readers and the raw consumers stand).
 */
function ensureAttrsContainer(block: Y.Map<unknown>): Y.Map<unknown> {
  const existing = attrsContainerOf(block);
  if (existing !== null) return existing;
  const fresh = new Y.Map<unknown>();
  block.set("attrs", fresh);
  return fresh;
}

/**
 * Writes one attr of the block. The aux path (a mapless block or a marked
 * fork) stands the marker, the canonical mirror and the aux entry in this
 * transaction; an unmarked block stands the canonical entry alone.
 */
function writeAttrStand(ydoc: Y.Doc, id: string, block: Y.Map<unknown>, key: string, value: unknown): void {
  const legacy = usesLegacyStand(ydoc, block);
  writeAttrValue(ensureAttrsContainer(block), key, value);
  if (!legacy) return;
  const identity = blockIdentityOf(block);
  if (identity === null) return;
  const aux = legacyAttrsAuxMap(ydoc);
  aux.set(auxMarkerKey(identity), id);
  writeAttrValue(aux, auxEntryKey(identity, key), value);
}

/**
 * Whether the block stands a REAL entry for the key: a canonical entry or an
 * aux entry on the aux path (the `removeBlockAttr`'s no-op guard — an empty
 * eagerly allocated container stands nothing, so a container-only block's
 * removal is a zero-update, zero-undo no-op).
 */
function attrStandHas(ydoc: Y.Doc, block: Y.Map<unknown>, key: string): boolean {
  const container = attrsContainerOf(block);
  if (container !== null && container._map.has(key)) return container.has(key);
  if (!usesLegacyStand(ydoc, block)) return false;
  const identity = blockIdentityOf(block);
  return identity !== null && legacyAttrsAuxMap(ydoc).has(auxEntryKey(identity, key));
}

/** Reads the canonical value, falling back only when the winning map has never seen the key. */
function effectiveAttr(block: Y.Map<unknown>, key: string): unknown {
  const container = attrsContainerOf(block);
  if (container !== null && container._map.has(key)) return container.get(key);
  const ydoc = block.doc;
  const identity = blockIdentityOf(block);
  if (ydoc === null || identity === null || !usesLegacyStand(ydoc, block)) return undefined;
  return legacyAttrsAuxMap(ydoc).get(auxEntryKey(identity, key));
}

/** Removes one attr of the block: the canonical entry and the aux entry go together (no stale fallback stands). */
function removeAttrStand(ydoc: Y.Doc, block: Y.Map<unknown>, key: string): void {
  attrsContainerOf(block)?.delete(key);
  if (!usesLegacyStand(ydoc, block)) return;
  const identity = blockIdentityOf(block);
  if (identity === null) return;
  legacyAttrsAuxMap(ydoc).delete(auxEntryKey(identity, key));
}

/**
 * The aux entries of one block instance the fallback read stands: every aux
 * entry of the block's identity whose key the canonical container does not
 * already stand (the fallback only for a missing key — the container is
 * authoritative per key).
 */
function readAttrStand(ydoc: Y.Doc, block: Y.Map<unknown>): Array<[string, unknown]> {
  if (!usesLegacyStand(ydoc, block)) return [];
  const identity = blockIdentityOf(block);
  if (identity === null) return [];
  const out: Array<[string, unknown]> = [];
  legacyAttrsAuxMap(ydoc).forEach((value, key) => {
    const parsed = parseStandKey(key);
    if (parsed === null || parsed.kind !== "entry") return;
    if (!identityEquals(parsed.identity, identity)) return;
    if (attrsContainerOf(block)?._map.has(parsed.attrKey)) return;
    out.push([parsed.attrKey, value]);
  });
  return out;
}

/**
 * Drops the block's aux marker and every aux entry of its identity (the
 * conversion / removal stand: the stand data is Yjs-layout-only residue keyed
 * by an identity that dies with the block's map). No marker = no entry (the
 * write path stands the marker with every entry), so the sweep stands off for
 * the common block.
 */
function clearBlockStand(ydoc: Y.Doc, block: Y.Map<unknown>): void {
  const identity = blockIdentityOf(block);
  if (identity === null) return;
  const aux = legacyAttrsAuxMap(ydoc);
  const marker = auxMarkerKey(identity);
  if (!aux.has(marker)) return;
  aux.delete(marker);
  const doomed: string[] = [];
  aux.forEach((_value, key) => {
    const parsed = parseStandKey(key);
    if (parsed !== null && parsed.kind === "entry" && identityEquals(parsed.identity, identity)) doomed.push(key);
  });
  for (const key of doomed) aux.delete(key);
}

export {
  LEGACY_ATTRS_AUX_NAME,
  attrStandHas,
  auxMarkerKey,
  blockIdentityOf,
  clearBlockStand,
  effectiveAttr,
  parseStandKey,
  readAttrStand,
  removeAttrStand,
  writeAttrStand,
};
export type { StandKey };
