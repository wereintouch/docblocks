import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, loadDoc } from "../src/core";

function seed() {
  const doc = createDoc({ id: "owner-commands" });
  const parent = doc.insertBlock("paragraph");
  const nested = doc.insertBlock("paragraph", { indent: 1 });
  doc.insertText(nested, 0, "nested text");
  const surface = doc.insertBlock("surface");
  const other = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  const phantom = doc.insertBlock("shape", { variant: "ellipse" }, { parent: other });
  const moved = doc.insertBlock("paragraph", {}, { parent: other });
  doc.insertText(moved, 0, "retained text");
  return { doc, parent, nested, surface, other, shape, phantom, moved };
}

function children(doc: ReturnType<typeof createDoc>, id: string): Y.Array<string> {
  const block = doc.raw.getMap("blocks").get(id);
  if (!(block instanceof Y.Map)) throw new Error("Missing block");
  const result = block.get("children");
  if (!(result instanceof Y.Array)) throw new Error("Missing children");
  return result as Y.Array<string>;
}

describe("commands respect projected block ownership", () => {
  it("preserves a legacy child whose fallback owner is the root", () => {
    const s = seed();
    const child = s.doc.raw.getMap("blocks").get(s.nested);
    if (!(child instanceof Y.Map)) throw new Error("Missing paragraph");
    child.delete("parent");
    children(s.doc, s.other).push([s.nested]);
    s.doc.removeBlock(s.other);
    expect(s.doc.getChildren(s.doc.meta.id)).toContain(s.nested);
    expect(s.doc.getText(s.nested)).toBe("nested text");
  });

  it("retains a concurrently moved block when removing its losing container", () => {
    const s = seed();
    const peer = loadDoc(s.doc.encode());
    s.doc.moveBlock(s.nested, s.surface, 0);
    peer.moveBlock(s.nested, s.other, 0);
    const left = s.doc.encode();
    const right = peer.encode();
    s.doc.applyUpdate(right);
    peer.applyUpdate(left);
    const owner = s.doc.getChildren(s.surface).includes(s.nested) ? s.surface : s.other;
    const loser = owner === s.surface ? s.other : s.surface;
    const updates: Uint8Array[] = [];
    s.doc.raw.on("update", (update: Uint8Array) => updates.push(update));
    s.doc.removeBlock(loser);
    expect(s.doc.getText(s.nested)).toBe("nested text");
    expect(s.doc.getChildren(owner)).toContain(s.nested);
    expect(updates).toHaveLength(1);
    peer.applyUpdate(updates[0]!);
    expect(peer.toJSON()).toEqual(s.doc.toJSON());
    s.doc.undo();
    peer.applyUpdate(updates[1]!);
    expect(peer.toJSON()).toEqual(s.doc.toJSON());
    expect(s.doc.getText(s.nested)).toBe("nested text");
  });

  it("removes the visible page segment without removing a phantom and restores it on undo", () => {
    const s = seed();
    const root = s.doc.raw.getArray<string>("rootOrder");
    root.insert(1, [s.moved]);
    root.insert(3, [s.nested]);
    const doc = loadDoc(s.doc.encode());
    const peer = loadDoc(doc.encode());
    const updates: Uint8Array[] = [];
    doc.raw.on("update", (update: Uint8Array) => updates.push(update));
    doc.removeBlock(s.parent);
    expect(doc.getBlock(s.nested)).toBeNull();
    expect(doc.getText(s.moved)).toBe("retained text");
    expect(doc.getChildren(s.other)).toContain(s.moved);
    expect(doc.raw.getArray<string>("rootOrder").toArray()).not.toContain(s.nested);
    expect(updates).toHaveLength(1);
    peer.applyUpdate(updates[0]!);
    expect(peer.toJSON()).toEqual(doc.toJSON());
    doc.undo();
    expect(doc.getText(s.nested)).toBe("nested text");
    expect(doc.getText(s.moved)).toBe("retained text");
    peer.applyUpdate(updates[1]!);
    expect(peer.toJSON()).toEqual(doc.toJSON());
  });

  it("reorders owned canvas children without changing a phantom or page position", () => {
    const s = seed();
    const page = s.doc.insertBlock("paragraph", {}, { parent: s.surface });
    const top = s.doc.insertBlock("shape", { variant: "rect" }, { parent: s.surface });
    children(s.doc, s.surface).insert(1, [s.phantom]);
    const doc = loadDoc(s.doc.encode());
    const peer = loadDoc(doc.encode());
    const blocks = doc.raw.getMap("blocks");
    const phantom = blocks.get(s.phantom);
    if (!(phantom instanceof Y.Map)) throw new Error("Missing phantom");
    const attrs = phantom.get("attrs");
    if (!(attrs instanceof Y.Map)) throw new Error("Missing attrs");
    const before = attrs.get("zIndex");
    const updates: Uint8Array[] = [];
    doc.raw.on("update", (update: Uint8Array) => updates.push(update));
    doc.setZOrder(s.shape, "forward");
    expect(doc.getChildren(s.surface)).toEqual([top, page, s.shape]);
    expect(attrs.get("zIndex")).toBe(before);
    expect(doc.getChildren(s.other)).toContain(s.phantom);
    expect(updates).toHaveLength(1);
    peer.applyUpdate(updates[0]!);
    expect(peer.toJSON()).toEqual(doc.toJSON());
    doc.undo();
    expect(doc.getChildren(s.surface)).toEqual([s.shape, page, top]);
    peer.applyUpdate(updates[1]!);
    expect(peer.toJSON()).toEqual(doc.toJSON());
  });

  it("drops duplicate owned slots when reordering while preserving page and phantom positions", () => {
    const s = seed();
    const page = s.doc.insertBlock("paragraph", {}, { parent: s.surface });
    const b = s.doc.insertBlock("shape", { variant: "rect" }, { parent: s.surface });
    const c = s.doc.insertBlock("shape", { variant: "rect" }, { parent: s.surface });
    children(s.doc, s.surface).insert(1, [s.shape, s.phantom]);
    const doc = loadDoc(s.doc.encode());
    doc.setZOrder(s.shape, "toFront");
    expect(doc.getChildren(s.surface)).toEqual([b, page, c, s.shape]);
    expect(children(doc, s.surface).toArray()).toEqual([b, s.phantom, page, c, s.shape]);
    expect(doc.getChildren(s.other)).toContain(s.phantom);
  });

  it("treats a phantom canvas child as outside the edge without a write", () => {
    const s = seed();
    children(s.doc, s.surface).push([s.phantom]);
    const doc = loadDoc(s.doc.encode());
    const updates: Uint8Array[] = [];
    doc.raw.on("update", (update: Uint8Array) => updates.push(update));
    const before = doc.toJSON();
    doc.setZOrder(s.shape, "forward");
    expect(updates).toHaveLength(0);
    expect(doc.toJSON()).toEqual(before);
    expect(doc.getChildren(s.other)).toContain(s.phantom);
  });
});
