import { describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "../src/core";
import type { Doc } from "../src/core";

function replicas() {
  const seed = createDoc({ id: "doc" });
  const id = seed.insertBlock("paragraph");
  seed.insertText(id, 0, "hello world");
  const bytes = seed.encode();
  return { id, a: loadDoc(bytes), b: loadDoc(bytes) };
}

function updatesFrom(doc: Doc): Uint8Array[] {
  const updates: Uint8Array[] = [];
  doc.raw.on("update", (bytes: Uint8Array) => updates.push(bytes));
  return updates;
}

describe("undo of a block removed concurrently with a text insertion", () => {
  it("restores the insertion on both replicas in one undo update", () => {
    const { id, a, b } = replicas();
    a.removeBlock(id);
    b.insertText(id, 5, "!!");
    const removal = a.encodeUpdate();
    const insertion = b.encodeUpdate();
    a.applyUpdate(insertion);
    b.applyUpdate(removal);
    a.applyUpdate(insertion);
    a.applyUpdate(b.encode()); // Includes the removal's echoed delete set.
    expect([a.getBlock(id), b.getBlock(id)]).toEqual([null, null]);
    const wire = updatesFrom(a);
    a.undo();
    expect(wire).toHaveLength(1);
    b.applyUpdate(wire[0]!);
    expect(a.canUndo).toBe(false);
    expect(a.getChildren("doc")).toEqual([id]);
    expect(a.getText(id)).toBe("hello!! world");
    expect(b.toJSON()).toEqual(a.toJSON());

    a.redo();
    expect(a.getBlock(id)).toBeNull();
    b.insertText(id, 0, "again: ");
    a.applyUpdate(b.encodeUpdate());
    a.undo();
    expect(a.getText(id)).toBe("again: hello!! world");
    b.applyUpdate(a.encodeUpdate());
    expect(b.toJSON()).toEqual(a.toJSON());
  });

  it.each([false, true])(
    "keeps surviving marks and leaves peer-deleted ranges deleted (reversed delivery: %s)",
    (reverse) => {
      const { id, a, b } = replicas();
      const updates = updatesFrom(b);
      a.removeBlock(id);
      b.insertText(id, 5, "abc");
      b.setMark(id, 5, 8, { type: "bold" });
      b.deleteText(id, 6, 7);
      b.deleteText(id, 0, 1);
      const runs = b.getRuns(id);
      for (const update of reverse ? [...updates].reverse() : updates) a.applyUpdate(update);
      a.undo();
      expect(a.getText(id)).toBe("elloac world");
      expect(a.getRuns(id)).toEqual(runs);
      b.applyUpdate(a.encodeUpdate());
      expect(b.toJSON()).toEqual(a.toJSON());
    }
  );

  it("does not revive text first received in an already-deleted snapshot", () => {
    const { id, a, b } = replicas();
    a.removeBlock(id);
    b.insertText(id, 5, "discarded");
    b.deleteText(id, 5, 14);
    b.applyUpdate(a.encodeUpdate());
    a.applyUpdate(b.encodeUpdate());
    a.undo();
    expect(a.getText(id)).toBe("hello world");
    b.applyUpdate(a.encodeUpdate());
    expect(b.toJSON()).toEqual(a.toJSON());
  });

  it("keeps the insertion with the removal step when another local step is undone first", () => {
    const { id, a, b } = replicas();
    a.removeBlock(id);
    const later = a.insertBlock("paragraph");
    b.insertText(id, 0, "peer: ");
    a.applyUpdate(b.encodeUpdate());
    a.undo();
    expect(a.getBlock(later)).toBeNull();
    expect(a.getBlock(id)).toBeNull();
    a.undo();
    expect(a.getText(id)).toBe("peer: hello world");
  });
});
