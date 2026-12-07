/**
 * The text storage model: a text block's content is a single `Y.Text` whose
 * per-character attributes are the marks. This is the CRDT-safe stand for the
 * former run array: formatting is a pure attribute operation (no text copy),
 * so concurrent formatting and deletion keep the text intact (character
 * identity is preserved). The JSON snapshot (`content: [{ text, marks }]`) is
 * derived from the delta and writes back into the single `Y.Text`.
 *
 * The attribute object and the `MarkSet` are isomorphic (mark name -> value:
 * `true` for toggles, an attribute object for `link`/`mention`/`color`/
 * `highlight`, an opaque value of any JSON shape for an unknown mark). The
 * conversions below deep-copy the values, preserving their shape (an array
 * is not a numerically-keyed object) and never aliasing into the store.
 */
import * as Y from "yjs";

import { MARK_REGISTRY, setOwn } from "@docblocks-core/schema";
import type { MarkName, MarkSet } from "@docblocks-core/schema";

/** All registered mark names. */
const MARK_NAMES = Object.keys(MARK_REGISTRY) as MarkName[];

/** The exclusive mark names (never coexist with other marks on a character). */
const EXCLUSIVE_MARK_NAMES = MARK_NAMES.filter((name) => MARK_REGISTRY[name].exclusive);

/** A Y.Text delta operation (insert / retain / delete with optional attributes). */
interface TextDeltaOp {
  insert?: string;
  retain?: number;
  delete?: number;
  attributes?: Record<string, unknown>;
}

/**
 * A deep copy of an opaque JSON value preserving its container shape (an
 * array is not reborn as a numerically-keyed object) so the copy never
 * aliases into (or out of) the attribute store. `undefined` entries drop;
 * reserved keys stand own properties.
 */
function cloneJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneJsonValue);
  if (typeof value === "object" && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) continue;
      setOwn(copy, key, cloneJsonValue(entry));
    }
    return copy;
  }
  return value;
}

/**
 * A `MarkSet` as a Y.Text attribute object (deep copy, `undefined` dropped,
 * shape preserved). Empty when the mark set is empty.
 */
function markSetToAttrs(marks: MarkSet): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(marks)) {
    if (value === undefined) continue;
    setOwn(attrs, name, cloneJsonValue(value));
  }
  return attrs;
}

/**
 * A Y.Text attribute object as a `MarkSet` (mirrors the snapshot reader:
 * `true` toggles kept, object values reduced to their string fields). The
 * cross-minor stand: an unknown mark name is preserved (its fields pass
 * through as-is, not only the string ones), and a non-boolean primitive
 * value (a future minor's additive value shape) is kept as-is — the data
 * is not lost on save, the reader/renderer stand the text without it, the
 * strict validator rejects it. A known mark's unknown fields stand the
 * same pass-through (a future minor's additive field on a known mark, any
 * value shape); a known field keeps the string stand (a non-string value
 * on a known field is corrupt data — a future minor cannot change a known
 * field's contract — and is dropped protectively).
 */
function attrsToMarkSet(attributes?: Record<string, unknown> | null): MarkSet {
  const marks = {} as MarkSet;
  if (attributes === null || attributes === undefined) return marks;
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) {
      setOwn(marks, name, true);
    } else if (typeof value === "object" && value !== null) {
      const spec = Object.hasOwn(MARK_REGISTRY, name) ? MARK_REGISTRY[name as MarkName] : undefined;
      // An unknown mark (or an array on a known one): the value stands as-is, deep-copied with its shape.
      if (spec === undefined || Array.isArray(value)) {
        setOwn(marks, name, cloneJsonValue(value));
        continue;
      }
      const attrs: Record<string, unknown> = {};
      const fields = spec.fields;
      for (const [key, attrValue] of Object.entries(value)) {
        if (attrValue === undefined) continue;
        // A known field stands the string contract; an unknown field (additive
        // cross-minor data) passes through, deep-copied.
        const knownField =
          (fields !== undefined && Object.hasOwn(fields, key)) || (fields === undefined && key === spec.attr);
        if (knownField && typeof attrValue !== "string") continue;
        setOwn(attrs, key, cloneJsonValue(attrValue));
      }
      setOwn(marks, name, attrs);
    } else {
      // A non-boolean primitive (string / number): a future minor's
      // additive value shape — kept as-is (the cross-minor stand).
      setOwn(marks, name, value);
    }
  }
  return marks;
}

/**
 * The maximal sub-spans of [from, to) that carry no exclusive mark. Formatting
 * a non-exclusive mark must skip characters that already hold an exclusive
 * mark (they stand untouched), so the caller formats exactly these spans.
 */
function exclusiveFreeSpans(content: Y.Text, from: number, to: number): Array<{ start: number; length: number }> {
  const spans: Array<{ start: number; length: number }> = [];
  let position = 0;
  for (const op of content.toDelta() as TextDeltaOp[]) {
    if (typeof op.insert === "string") {
      const length = op.insert.length;
      const carriesExclusive = EXCLUSIVE_MARK_NAMES.some((name) => name in (op.attributes ?? {}));
      const start = Math.max(position, from);
      const end = Math.min(position + length, to);
      if (start < end && !carriesExclusive) spans.push({ start, length: end - start });
      position += length;
    } else if (typeof op.retain === "number") {
      position += op.retain;
    }
  }
  return spans;
}

export { attrsToMarkSet, cloneJsonValue, exclusiveFreeSpans, markSetToAttrs, MARK_NAMES as ALL_MARK_NAMES };
export type { TextDeltaOp };
