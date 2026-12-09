import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, loadDoc } from "../src/core";
import type { Doc } from "../src/core";

function block(doc: Doc, id: string): Y.Map<unknown> {
  return doc.raw.getMap("blocks").get(id) as Y.Map<unknown>;
}

function attrs(doc: Doc, id: string): Y.Map<unknown> {
  return block(doc, id).get("attrs") as Y.Map<unknown>;
}

function exchange(a: Doc, b: Doc): void {
  const ab = a.encodeUpdate(Y.encodeStateVector(b.raw));
  const ba = b.encodeUpdate(Y.encodeStateVector(a.raw));
  b.applyUpdate(ab);
  a.applyUpdate(ba);
}

function legacy(): { bytes: Uint8Array; id: string } {
  const doc = createDoc();
  const id = doc.insertBlock("code");
  block(doc, id).delete("attrs");
  return { bytes: doc.encode(), id };
}

function snapshot(doc: Doc, id: string): unknown {
  return (doc.getBlock(id) as { attrs?: unknown }).attrs;
}

describe("legacy canonical deletion", () => {
  for (const race of [false, true]) {
    it(`honors old-client delete, reload and undo (race: ${race})`, () => {
      const { bytes, id } = legacy();
      const a = loadDoc(bytes);
      const b = loadDoc(bytes);
      a.updateBlock(id, { caption: "caption" });
      if (race) b.updateBlock(id, { language: "ts" });
      exchange(a, b);
      const winning = attrs(a, id);
      const key = race && !winning.has("caption") ? "language" : "caption";
      const retained = key === "caption" ? "language" : "caption";
      const value = winning.get(key);
      const expected = race ? { caption: "caption", language: "ts" } : { caption: "caption" };
      expect(snapshot(a, id)).toEqual(expected);
      expect(snapshot(b, id)).toEqual(expected);
      expect(value).toBe(key === "caption" ? "caption" : "ts");
      const old = loadDoc(a.encode());
      const oldAttrs = attrs(old, id);
      const undo = new Y.UndoManager(oldAttrs);
      oldAttrs.delete(key);
      exchange(a, old);
      const deleted = race ? { [retained]: retained === "caption" ? "caption" : "ts" } : undefined;
      expect(snapshot(a, id)).toEqual(deleted);
      expect(snapshot(old, id)).toEqual(deleted);
      expect(snapshot(loadDoc(a.encode()), id)).toEqual(deleted);
      const before = a.encode();
      a.removeBlockAttr(id, key);
      expect(a.encode()).toEqual(before);
      undo.undo();
      exchange(a, old);
      expect(snapshot(a, id)).toEqual(expected);
      expect(snapshot(old, id)).toEqual(expected);
      expect(snapshot(loadDoc(a.encode()), id)).toEqual(expected);
      undo.redo();
      exchange(a, old);
      expect(snapshot(a, id)).toEqual(deleted);
      expect(snapshot(old, id)).toEqual(deleted);
      expect(snapshot(loadDoc(a.encode()), id)).toEqual(deleted);
      undo.destroy();
    });
  }

  it("uses a fallback indent when validating an insert", () => {
    const base = createDoc();
    base.insertBlock("paragraph");
    const id = base.insertBlock("paragraph", { indent: 1 });
    block(base, id).delete("attrs");
    const doc = loadDoc(base.encode());
    const item = block(doc, id)._item!;
    const aux = doc.raw.getMap("legacyAttrs");
    aux.set(JSON.stringify([item.id.client, item.id.clock]), id);
    aux.set(JSON.stringify([item.id.client, item.id.clock, "indent"]), 1);
    expect(snapshot(doc, id)).toEqual({ indent: 1 });
    const inserted = doc.insertBlock("paragraph", { indent: 2 });
    expect(snapshot(doc, inserted)).toEqual({ indent: 2 });
  });
});
