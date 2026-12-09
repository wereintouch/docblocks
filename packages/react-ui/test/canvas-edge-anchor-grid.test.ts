import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import { connectorHandlePoints } from "../src/canvas/geometry";

describe("resized connector anchors", () => {
  it("uses the grid-adjusted port for the line and handles during resize", () => {
    const doc = createDoc({ id: "resize-anchor" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    const id = doc.insertBlock(
      "connector",
      { start: { blockId: shape, port: "north", portT: 0.3 }, end: { x: 200, y: 0 } },
      { parent: surface }
    );
    const children = doc.getChildren(surface);
    const blocks = Object.fromEntries(children.map((child) => [child, doc.getBlock(child)!]));
    const connector = doc.getBlock(id);
    if (connector?.type !== "connector") throw new Error("connector missing");
    const preview = {
      movePreview: null,
      resizePreview: { id: shape, box: { x: 0, y: 0, w: 140, h: 60 } },
      endpointDrag: null,
      endpointPreview: null,
      segmentDrag: null,
    };
    const line = connectorLineGeometryOf(id, connector, children, blocks, preview);
    const handles = connectorHandlePoints(children, blocks, id, preview);
    expect(line?.startDraw).toMatchObject({ x: -30, y: -30 });
    expect(handles?.start).toEqual({ x: -30, y: -30 });
  });
});
