import { describe, expect, it } from "vitest";

import { createDoc, fromJSON } from "docblocks-core";

import { copyCanvasItems, pasteCanvasItems } from "../src/canvas/clipboard";
import { autoMembership } from "../src/canvas/membership";
import { createShapeSessions } from "../src/canvas/viewport/session-shape";
import { createViewportStore } from "../src/canvas/viewport/viewport-store";

function scene() {
  const doc = createDoc({ id: "canvas-image" });
  const surface = doc.insertBlock("surface");
  const image = doc.insertBlock(
    "image",
    { src: "opaque:asset/key", caption: "caption", width: 120 },
    { parent: surface }
  );
  doc.setGeometry(image, { x: 400, y: 0, w: 80, h: 60 });
  const group = doc.insertBlock("group", { members: [] }, { parent: surface });
  doc.setGeometry(group, { x: 0, y: 0, w: 240, h: 160 });
  return { doc, surface, image, group };
}

describe("canvas images", () => {
  it("copies image data and pastes into a group in one undo step", () => {
    const { doc, surface, image, group } = scene();
    const clip = copyCanvasItems(doc, [image]);
    expect(clip).not.toBeNull();
    doc.updateBlock(image, { caption: "changed" });
    const ids = pasteCanvasItems(doc, clip!, surface, { x: 0, y: 0 });
    expect(ids).toHaveLength(1);
    expect(doc.getBlock(ids![0]!)).toMatchObject({
      type: "image",
      attrs: { src: "opaque:asset/key", caption: "caption", width: 120 },
      geometry: { x: 0, y: 0, w: 80, h: 60 },
    });
    expect(doc.getBlock(group)).toMatchObject({ attrs: { members: [ids![0]] } });
    doc.undo();
    expect(doc.getBlock(ids![0]!)).toBeNull();
    expect(doc.getBlock(group)).toMatchObject({ attrs: { members: [] } });
  });

  it("copies group image members and excludes page images even with geometry", () => {
    const { doc, surface, image, group } = scene();
    doc.updateBlock(group, { members: [image] });
    const page = doc.insertBlock("image", { src: "page" });
    doc.setGeometry(page, { x: 0, y: 0, w: 80, h: 60 });
    expect(copyCanvasItems(doc, [page])).toBeNull();
    const clip = copyCanvasItems(doc, [group]);
    expect(clip?.entries.map((entry) => entry.id)).toEqual([group, image]);
    const pasted = pasteCanvasItems(doc, clip!, surface, { x: 800, y: 0 });
    const pastedGroup = doc.getBlock(pasted![0]!);
    expect(pastedGroup?.type).toBe("group");
    if (pastedGroup?.type !== "group") throw new Error("Missing group");
    expect(pastedGroup.attrs.members).toHaveLength(1);
    expect(doc.getBlock(pastedGroup.attrs.members[0]!)).toMatchObject({
      type: "image",
      attrs: { src: "opaque:asset/key" },
    });
  });

  it("copies a future image through strict insertion without changing the source", () => {
    const { doc, surface, image } = scene();
    const json = doc.toJSON();
    const block = json.blocks[image]!;
    if (!("attrs" in block)) throw new Error("Missing attributes");
    Object.assign(block.attrs!, { future: { value: "opaque" } });
    const loaded = fromJSON(json);
    const clip = copyCanvasItems(loaded, [image]);
    const pasted = pasteCanvasItems(loaded, clip!, surface, { x: 800, y: 0 });
    expect(pasted).not.toBeNull();
    expect(loaded.getBlock(pasted![0]!)).toMatchObject({ attrs: { src: "opaque:asset/key" } });
    expect(loaded.getBlock(image)).toMatchObject({ attrs: { future: { value: "opaque" } } });
  });

  it("joins at creation and joins and leaves on drag", () => {
    const { doc, image, group } = scene();
    doc.transact(() => {
      doc.setGeometry(image, { x: 0, y: 0, w: 80, h: 60 });
      autoMembership(doc, image);
    });
    expect(doc.getBlock(group)).toMatchObject({ attrs: { members: [image] } });
    const store = createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
    const session = createShapeSessions(store, doc);
    session.beginMove([image], 0, 0);
    session.moveDrag(400, 0);
    expect(store.getState().dropIndicators).toMatchObject([{ id: image, kind: "out" }]);
    session.endMove();
    expect(doc.getBlock(group)).toMatchObject({ attrs: { members: [] } });
    session.beginMove([image], 0, 0);
    session.moveDrag(-400, 0);
    expect(store.getState().dropIndicators).toMatchObject([{ id: image, kind: "in" }]);
    session.endMove();
    expect(doc.getBlock(group)).toMatchObject({ attrs: { members: [image] } });
  });
});
