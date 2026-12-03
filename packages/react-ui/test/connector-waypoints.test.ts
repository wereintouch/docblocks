// @vitest-environment jsdom
// The connector's waypoints (the bend points): the stored route's order,
// the in-flight waypoint drag's live point (the dot follows the handle and
// the line redraws through it), and the route's endpoints' stand (the
// resolved points — the waypoints' add stands the line's ends unchanged).
import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import { connectorWaypointPoints } from "../src/canvas/geometry";
import type { CanvasSession } from "../src/canvas/viewport";

const CREATED_AT = "2026-11-20T00:00:00.000Z";

type TestDoc = ReturnType<typeof createDoc>;

/** The two shapes + the connector with stored waypoints (the edge anchor —
 * the waypoint-less line's own endpoints, the line's ends stand unchanged). */
function seededDoc(): { doc: TestDoc; connector: string } {
  const doc = createDoc({ id: "connector-waypoints", createdAt: CREATED_AT });
  const surface = doc.insertBlock("surface");
  const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(left, { x: -200, y: 0, w: 100, h: 80 });
  const right = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(right, { x: 200, y: 0, w: 100, h: 80 });
  const connector = doc.insertBlock(
    "connector",
    {
      start: { blockId: left },
      end: { blockId: right },
      points: [
        [0, 0],
        [100, 50],
      ],
    } as never,
    { parent: surface }
  );
  return { doc, connector };
}

const EMPTY_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

function routeOf(doc: TestDoc, connector: string, session: CanvasSession = EMPTY_SESSION): string {
  const block = doc.getBlock(connector);
  if (block === null || block.type !== "connector") throw new Error("the connector stands absent");
  const parent = doc.getChildren(doc.meta.id)[0]!;
  const children = doc.getChildren(parent);
  const blocks: Record<string, NonNullable<ReturnType<TestDoc["getBlock"]>>> = {};
  for (const id of children) {
    const child = doc.getBlock(id);
    if (child !== null) blocks[id] = child;
  }
  return connectorLineGeometryOf(connector, block, children, blocks, session)!.path;
}

describe("the connector's waypoints", () => {
  it("the route stands the stored points' own order (between the endpoints)", () => {
    const { doc, connector } = seededDoc();
    // The plain refs' endpoints stand the edge anchors (the boxes' east /
    // west midpoints) — the waypoint-less line's own endpoints.
    expect(routeOf(doc, connector)).toBe("M -150 0 L 0 0 L 100 50 L 150 0");
  });

  it("the waypoint's drag stands its live point in the route", () => {
    const { doc, connector } = seededDoc();
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      endpointDrag: { connectorId: connector, which: "waypoint", index: 1 },
      endpointPreview: { point: { x: 120, y: 70 }, snap: null },
    };
    expect(routeOf(doc, connector, live)).toBe("M -150 0 L 0 0 L 120 70 L 150 0");
  });

  it("the dots stand the stored points (and follow the drag)", () => {
    const { doc, connector } = seededDoc();
    const block = doc.getBlock(connector);
    expect(connectorWaypointPoints(block ?? undefined, null)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 50 },
    ]);
    const points = connectorWaypointPoints(block ?? undefined, {
      movePreview: null,
      resizePreview: null,
      endpointDrag: { connectorId: connector, which: "waypoint", index: 0 },
      endpointPreview: { point: { x: -20, y: 30 }, snap: null },
    });
    expect(points).toEqual([
      { x: -20, y: 30 },
      { x: 100, y: 50 },
    ]);
  });
});
