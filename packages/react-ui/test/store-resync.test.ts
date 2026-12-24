import { describe, expect, it } from "vitest";

import { createDoc, openDoc } from "docblocks-core";

import { createEditorStore } from "../src/state/store";

/**
 * The mount resync: the store is seeded in render while the doc subscription
 * lands in the mount effect, so the provider resyncs over the doc's snapshot
 * once the subscription stands. An unmoved doc stands a no-op, and the
 * reference-stability contract holds over both paths.
 */

const CREATED_AT = "2026-10-10T00:00:00.000Z";

/** A store over the doc, wired to the doc change feed exactly as the EditorProvider does. */
function setup() {
  const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
  const store = createEditorStore(doc);
  const unsubscribe = doc.onChange((change) => store.getState().applyChange(change));
  return { doc, store, unsubscribe };
}

describe("the mount resync", () => {
  it("applies the changes committed before the subscription (the mount window)", () => {
    // The store is seeded in render, the doc subscription lands later: a
    // state that arrives in between reaches no listener.
    const doc = openDoc({ id: "doc-1" });
    const store = createEditorStore(doc);
    const server = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const p = server.insertBlock("paragraph");
    server.insertText(p, 0, "arrived in the window");

    doc.applyUpdate(server.encode());
    expect(store.getState().blocks[p]).toBeUndefined();
    expect(store.getState().rootChildren).toEqual([]);

    const unsubscribe = doc.onChange((change) => store.getState().applyChange(change));
    store.getState().resync();

    expect(store.getState().rootChildren).toEqual([p]);
    expect(store.getState().blocks[p]).toMatchObject({
      type: "paragraph",
      content: [{ text: "arrived in the window", marks: {} }],
    });
    expect(store.getState().meta).toEqual({ v: 1, id: "doc-1", title: "", createdAt: CREATED_AT });
    unsubscribe();
  });

  it.each(["indent", "list", "type"])("updates the sequence stamp for a missed %s change", (field) => {
    const doc = createDoc({ id: "doc-gap", createdAt: CREATED_AT });
    doc.insertBlock("paragraph");
    const id = doc.insertBlock("list-item", { list: "bullet" });
    const store = createEditorStore(doc);
    const before = store.getState();
    if (field === "indent") doc.updateBlock(id, { indent: 1 });
    if (field === "list") doc.updateBlock(id, { list: "number" });
    if (field === "type") doc.changeBlockType(id, "paragraph");

    store.getState().resync();

    expect(store.getState().rootChildren).toBe(before.rootChildren);
    expect(store.getState().seqStamp).toBe(before.seqStamp + 1);
  });

  it("does not invalidate the sequence for a missed content-only change", () => {
    const doc = createDoc({ id: "doc-gap", createdAt: CREATED_AT });
    const id = doc.insertBlock("paragraph");
    const store = createEditorStore(doc);
    const before = store.getState();
    doc.insertText(id, 0, "new content");
    store.getState().resync();
    expect(store.getState().seqStamp).toBe(before.seqStamp);
    expect(store.getState().chromeStamp).toBe(before.chromeStamp);
    expect(store.getState().blocks[id]).not.toBe(before.blocks[id]);
  });

  it("keeps every reference when the doc did not move", () => {
    const { doc, store } = setup();
    doc.insertBlock("paragraph");
    const before = store.getState();

    store.getState().resync();

    const after = store.getState();
    expect(after.blocks).toBe(before.blocks);
    expect(after.rootChildren).toBe(before.rootChildren);
    expect(after.meta).toBe(before.meta);
    expect(after.changeStamp).toBe(before.changeStamp);
    expect(after.seqStamp).toBe(before.seqStamp);
    expect(after.chromeStamp).toBe(before.chromeStamp);
  });

  it("keeps the unchanged blocks' references over an unmoved snapshot", () => {
    const { doc, store } = setup();
    const p1 = doc.insertBlock("paragraph");
    doc.insertText(p1, 0, "stays");
    const before = store.getState();

    store.getState().resync();

    expect(store.getState().blocks[p1]).toBe(before.blocks[p1]);
    expect(store.getState().rootChildren).toBe(before.rootChildren);
  });
});
