import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import { nudgeSelection } from "../src/canvas/nudge";
import { createShapeSessions } from "../src/canvas/viewport/session-shape";
import { createViewportStore } from "../src/canvas/viewport/viewport-store";

describe("canvas grid move routes", () => {
  it("moves a manual route with both anchors but not with one anchor", () => {
    const doc = createDoc({ id: "move-routes" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const line = doc.insertBlock(
      "connector",
      { start: { blockId: a }, end: { blockId: b }, points: [[10, 20]] },
      { parent: surface }
    );
    nudgeSelection(doc, [a], 10, 0);
    expect(doc.getBlock(line)).toMatchObject({ attrs: { points: [[10, 20]] } });
    nudgeSelection(doc, [a, b], 10, 20);
    expect(doc.getBlock(line)).toMatchObject({ attrs: { points: [[20, 40]] } });
  });

  it("previews and commits snapped drag routes in one undo", () => {
    const doc = createDoc({ id: "drag-routes" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(a, { x: 0, y: 0, w: 40, h: 40 });
    const line = doc.insertBlock(
      "connector",
      { start: { blockId: a }, end: { x: 90, y: 30 }, points: [[50, 20]] },
      { parent: surface }
    );
    const blocks = { [a]: doc.getBlock(a)!, [line]: doc.getBlock(line)! };
    const connector = doc.getBlock(line);
    if (connector?.type !== "connector") throw new Error("Missing connector");
    const store = createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
    const session = createShapeSessions(store, doc);
    session.beginMove([a, line], 0, 0);
    session.moveDrag(14, 16);
    const preview = store.getState().movePreview;
    const geometry = connectorLineGeometryOf(line, connector, [a, line], blocks, {
      movePreview: preview,
      resizePreview: null,
      endpointDrag: null,
      endpointPreview: null,
      segmentDrag: null,
    });
    expect(geometry?.endDraw).toMatchObject({ x: 100, y: 50 });
    expect(geometry?.path).toContain("60 40");
    session.endMove();
    expect(doc.getBlock(line)).toMatchObject({ attrs: { points: [[60, 40]], end: { x: 100, y: 50 } } });
    doc.undo();
    expect(doc.getBlock(line)).toMatchObject({ attrs: { points: [[50, 20]], end: { x: 90, y: 30 } } });
    expect(doc.getBlock(a)).toMatchObject({ geometry: { x: 0, y: 0 } });
  });

  it("translates both sector axes when a group moves its members", () => {
    const doc = createDoc({ id: "group-routes" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const b = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(a, { x: 0, y: 0, w: 40, h: 40 });
    doc.setGeometry(b, { x: 200, y: 100, w: 40, h: 40 });
    const group = doc.insertBlock("group", { members: [a, b] }, { parent: surface });
    const line = doc.insertBlock(
      "connector",
      {
        start: { blockId: a },
        end: { blockId: b },
        variant: "straight",
        sectors: [
          { axis: "h", offset: 20, from: [50, 20], to: [80, 20] },
          { axis: "v", offset: 80, from: [80, 20], to: [80, 50] },
        ],
      },
      { parent: surface }
    );
    nudgeSelection(doc, [group], 10, 20);
    expect(doc.getBlock(line)).toMatchObject({
      attrs: {
        sectors: [
          { axis: "h", offset: 40, from: [60, 40], to: [90, 40] },
          { axis: "v", offset: 90, from: [90, 40], to: [90, 70] },
        ],
      },
    });
  });

  it("moves selected free ends only with an object", () => {
    const doc = createDoc({ id: "move-free" });
    const surface = doc.insertBlock("surface");
    const a = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const line = doc.insertBlock(
      "connector",
      { start: { blockId: a }, end: { x: 90, y: 30 }, points: [[10, 20]] },
      { parent: surface }
    );
    expect(nudgeSelection(doc, [line], 10, 0)).toBeNull();
    nudgeSelection(doc, [a, line], 10, 20);
    expect(doc.getBlock(line)).toMatchObject({ attrs: { end: { x: 100, y: 50 }, points: [[20, 40]] } });
  });
});
