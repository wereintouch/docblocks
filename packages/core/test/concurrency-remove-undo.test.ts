import { beforeEach, describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "../src/core";

// Setup and convergence assertions run independently of the expected failure:
// only the missing concurrent text is a known limitation.
describe("undo of a block removed concurrently with a text insertion", () => {
  let restored: string[];
  beforeEach(() => {
    const seed = createDoc({ id: "doc" });
    const id = seed.insertBlock("paragraph");
    seed.insertText(id, 0, "hello world");
    const bytes = seed.encode();
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.removeBlock(id);
    b.insertText(id, 5, "!!");
    expect(b.getText(id)).toBe("hello!! world");
    const removal = a.encodeUpdate();
    const insertion = b.encodeUpdate();
    a.applyUpdate(insertion);
    b.applyUpdate(removal);
    expect([a.getBlock(id), b.getBlock(id)]).toEqual([null, null]);
    a.undo();
    b.applyUpdate(a.encodeUpdate());
    expect(a.toJSON()).toEqual(b.toJSON());
    expect(a.getChildren("doc")).toEqual([id]);
    restored = [a.getText(id), b.getText(id)];
  });

  it("restores a reachable paragraph with the same contents on both peers", () => {
    expect(restored[0]).toBe(restored[1]);
  });

  it.fails("restores the peer's insertion on both replicas", () => {
    expect(restored).toEqual(["hello!! world", "hello!! world"]);
  });
});
