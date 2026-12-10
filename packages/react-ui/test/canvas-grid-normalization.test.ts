import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { normalizeGrid } from "../src/canvas/canvas-view/normalize-grid";
import { knownBlocks } from "../src/state";

function scene() {
  const doc = createDoc({ id: "grid" });
  const surface = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  const pen = doc.insertBlock(
    "shape",
    {
      variant: "rect",
      points: [
        [1, 2],
        [3, 4],
      ],
    },
    { parent: surface }
  );
  const connector = doc.insertBlock(
    "connector",
    {
      start: { blockId: shape, port: "north", portT: 1 / 3 },
      end: { x: 16, y: -16 },
      points: [[13, 27]],
      sectors: [{ axis: "h", offset: 13, from: [2, 13], to: [28, 13] }],
    },
    { parent: surface }
  );
  doc.setGeometry("grid", { x: 7, y: 0, w: 81, h: 99 });
  doc.setGeometry(shape, { x: 1007, y: 3, w: 97, h: 63 });
  doc.setGeometry(pen, { x: 2, y: 8, w: 13, h: 17 });
  return { doc, shape, pen, connector };
}

function patches(doc: ReturnType<typeof createDoc>) {
  return normalizeGrid(knownBlocks(doc.toJSON().blocks), doc.meta.id, doc.getChildren(doc.meta.id));
}

describe("canvas entry grid normalization", () => {
  it("calculates root, offscreen children, pen and connector patches against final boxes", () => {
    const { doc, shape, pen, connector } = scene();
    expect(patches(doc)).toEqual([
      { id: "grid", geometry: { x: 10, w: 80, h: 100 } },
      { id: shape, geometry: { x: 1010, y: 0, w: 100, h: 60 } },
      { id: pen, geometry: { x: 0, y: 10 } },
      {
        id: connector,
        attrs: {
          start: { blockId: shape, port: "north", portT: 0.3 },
          end: { x: 20, y: -20 },
          points: [[10, 30]],
          sectors: [{ axis: "h", offset: 10, from: [0, 10], to: [30, 10] }],
        },
      },
    ]);
  });

  it("skips a connector patch when untouched fields are malformed", () => {
    const { doc, connector } = scene();
    const blocks = knownBlocks(doc.toJSON().blocks);
    const block = blocks[connector];
    if (!block || block.type !== "connector") throw new Error("missing connector");
    block.attrs = {
      ...block.attrs,
      start: null,
      end: { x: 16, y: -16, future: "kept" },
      points: [null, [13, 27]],
      sectors: [null],
    } as unknown as typeof block.attrs;
    const patch = normalizeGrid(blocks, "grid", doc.getChildren("grid")).find((item) => item.id === connector);
    expect(patch?.attrs).toBeUndefined();
  });

  it("returns no changes for clean or normalized documents", () => {
    const doc = createDoc({ id: "clean" });
    expect(patches(doc)).toEqual([]);
    const old = scene().doc;
    old.applyMaintenancePatches(patches(old));
    expect(patches(old)).toEqual([]);
  });
});
