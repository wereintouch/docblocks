import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { snapEdgePoint, snapEndpointEdge } from "../src/canvas/viewport/utils";

describe("connector edge grid", () => {
  it("snaps along the edge's own axis in both single and surface searches", () => {
    const doc = createDoc({ id: "grid-edge" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(shape, { x: 0, y: 0, w: 100, h: 60 });
    expect(snapEdgePoint(doc, shape, { x: -27, y: -30 })).toEqual({ blockId: shape, port: "north", t: 0.2 });
    expect(snapEndpointEdge(doc, surface, { x: 50, y: 14 })).toEqual({ blockId: shape, port: "east", t: 40 / 60 });
  });
});
