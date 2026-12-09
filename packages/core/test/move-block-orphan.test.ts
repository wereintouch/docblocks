import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidOperationError, createDoc } from "../src/core";
import type { Doc } from "../src/core";
import { undoManagerOf } from "../src/core/history";
import type { DocJSON } from "../src/schema";
import { validateDoc } from "../src/schema";

/**
 * An orphan retains a block entry but has no live order slot. Moving it
 * must fail without modifying the document.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

const newDoc = (): Doc => createDoc({ id: "d-orph", createdAt: CREATED_AT });

/** The orphan's pre-state: the JSON, the wire size, and the undo depth. */
interface Before {
  json: DocJSON;
  bytes: number;
  depth: number;
}

const beforeOf = (doc: Doc): Before => ({
  json: doc.toJSON(),
  bytes: doc.encode().byteLength,
  depth: undoManagerOf(doc.raw).undoStack.length,
});

/** A typed rejection left no write: the doc, the wire, and the history stand untouched. */
const expectNoWrite = (doc: Doc, before: Before): void => {
  expect(doc.toJSON()).toEqual(before.json);
  expect(doc.encode().byteLength).toBe(before.bytes);
  expect(undoManagerOf(doc.raw).undoStack.length).toBe(before.depth);
};

/** The orphan pin: a surviving sibling, the orphan entry, its order slot removed (raw). */
const orphanOf = (doc: Doc): string => {
  doc.insertBlock("paragraph"); // a surviving sibling (the order stays non-empty)
  const id = doc.insertBlock("paragraph");
  const rootOrder = doc.raw.getArray("rootOrder");
  rootOrder.delete(rootOrder.toArray().indexOf(id), 1);
  return id;
};

const expectThrows = (fn: () => unknown, ctor: new (message: string) => Error): Error => {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ctor);
    return error as Error;
  }
  throw new Error("expected the command to throw");
};

describe("moveBlock over an orphan", () => {
  it("rejects the stale owner field (fromIndex === -1): the entry names a parent that no longer lists it", () => {
    // A concurrent removal can leave the owner field pointing at an absent slot.
    const doc = newDoc();
    const id = orphanOf(doc);
    const before = beforeOf(doc);
    const root = doc.meta.id;

    const error = expectThrows(() => doc.moveBlock(id, root, 0), InvalidOperationError);
    expect(error.message).toContain(`is not in the children of its parent "${root}"`);
    expectNoWrite(doc, before);
    // The orphan entry stands (the read path tolerates it by construction;
    // the strict validator flags it, the data is not rewritten).
    expect(doc.getBlock(id)).not.toBeNull();
    expect(doc.getChildren(root)).toHaveLength(1);
    expect(validateDoc(doc.toJSON()).map((entry) => entry.message)).toContain(
      `Orphan block "${id}" (unreachable from root).`
    );
  });

  it("rejects the absent owner field (the legacy orphan): no parent, no slot", () => {
    // The legacy shape: the `parent` field is absent (pre-field state) —
    // the array search finds no slot either, so the parent lookup is null.
    const doc = newDoc();
    const id = orphanOf(doc);
    const root = doc.meta.id;
    const entry = doc.raw.getMap("blocks").get(id);
    if (!(entry instanceof Y.Map)) throw new Error("the orphan entry must be a Y.Map");
    entry.delete("parent");
    // The raw shaping above is itself a write: the pre-state is captured after it.
    const before = beforeOf(doc);

    const error = expectThrows(() => doc.moveBlock(id, root, 0), InvalidOperationError);
    expect(error.message).toContain(`Block "${id}" has no parent`);
    expectNoWrite(doc, before);
    expect(doc.getBlock(id)).not.toBeNull();
  });

  it("rejects the stale owner field over a removed container (the entry outlives its parent)", () => {
    // The race's third shape: the parent's deletion cascade ran before the
    // move landed — the entry survives, the container is gone, and the
    // `parent` field still names the removed container.
    const doc = newDoc();
    const surface = doc.insertBlock("surface");
    const id = doc.insertBlock("paragraph", undefined, { parent: surface });

    // Drop the orphan's slot in the surface and the surface's entry (raw):
    // the orphan names a parent that no longer exists. The raw shaping is
    // itself a write, so the pre-state is captured after it.
    const surfEntry = doc.raw.getMap("blocks").get(surface);
    if (!(surfEntry instanceof Y.Map)) throw new Error("the surface entry must be a Y.Map");
    const children = surfEntry.get("children");
    if (children instanceof Y.Array) children.delete(children.toArray().indexOf(id), 1);
    doc.raw.getMap("blocks").delete(surface);
    const before = beforeOf(doc);

    const error = expectThrows(() => doc.moveBlock(id, doc.meta.id, 0), InvalidOperationError);
    expect(error.message).toContain(`Blocks "${surface}" and "${doc.meta.id}" must have children`);
    expectNoWrite(doc, before);
    expect(doc.getBlock(id)).not.toBeNull();
    expect(doc.getBlock(surface)).toBeNull();
  });
});
