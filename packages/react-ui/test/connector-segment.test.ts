// @vitest-environment jsdom
// The orthogonal connector's segment editing (the drawio-parity stand): the
// run's pick, the stepped parallel move (the stub ends keep a jog), the
// collinear merge, and the custom route's stand (the stored bends, the
// avoidance off).
import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import { nearestSegmentOf, segmentAxisOf, simplifyRoute, steppedSegmentDelta } from "../src/canvas/connector-segment";
import type { CanvasSession } from "../src/canvas/viewport";

const CREATED_AT = "2026-11-30T00:00:00.000Z";

describe("the segment's axis", () => {
  it("stands the movable axis: a vertical run moves in x, a horizontal in y", () => {
    expect(segmentAxisOf({ x: 0, y: 0 }, { x: 0, y: 50 })).toBe("x");
    expect(segmentAxisOf({ x: 0, y: 0 }, { x: 50, y: 0 })).toBe("y");
    expect(segmentAxisOf({ x: 0, y: 0 }, { x: 50, y: 50 })).toBeNull();
    expect(segmentAxisOf({ x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull();
  });

  it("steps the parallel move over the 10-px grid", () => {
    expect(steppedSegmentDelta(4)).toBe(0);
    expect(steppedSegmentDelta(6)).toBe(10);
    expect(steppedSegmentDelta(-14)).toBe(-10);
    expect(steppedSegmentDelta(25)).toBe(30);
  });
});

describe("the segment's pick", () => {
  // The route: the port's stub runs stand off the pick (the attachment).
  const ROUTE = [
    { x: -18, y: 0 },
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 218, y: 100 },
  ];

  it("picks the nearest inner run", () => {
    expect(nearestSegmentOf(ROUTE, { x: 50, y: 3 }, 8)).toBe(1);
    expect(nearestSegmentOf(ROUTE, { x: 103, y: 50 }, 8)).toBe(2);
    // The port attachment runs stand off (the presses there select the line).
    expect(nearestSegmentOf(ROUTE, { x: -9, y: 0 }, 8)).toBeNull();
  });

  it("stands no pick past the reach", () => {
    expect(nearestSegmentOf(ROUTE, { x: 50, y: 40 }, 8)).toBeNull();
  });
});

describe("the collinear merge", () => {
  it("merges two parallel runs aligned into one line", () => {
    // The jog collapses: the two collinear horizontal runs become one piece.
    const route = simplifyRoute([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(route).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
  });

  it("keeps the real bends and drops the duplicates", () => {
    const route = simplifyRoute([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(route).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]);
  });
});

type TestDoc = ReturnType<typeof createDoc>;

const EMPTY_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

/** Two shapes + the orthogonal line between their ports; the optional stored
 *  bends and the blocker box (the avoidance's input). */
function scene(
  bends: [number, number][],
  blocker?: { x: number; y: number; w: number; h: number }
): {
  doc: TestDoc;
  connector: string;
} {
  const doc = createDoc({ id: "connector-segment", createdAt: CREATED_AT });
  const surface = doc.insertBlock("surface");
  const left = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(left, { x: -300, y: 0, w: 100, h: 100 });
  const right = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(right, { x: 300, y: 0, w: 100, h: 100 });
  if (blocker !== undefined) {
    const block = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    doc.setGeometry(block, blocker);
  }
  const connector = doc.insertBlock(
    "connector",
    {
      start: { blockId: left, port: "east" },
      end: { blockId: right, port: "west" },
      variant: "orthogonal",
      points: bends,
    } as never,
    { parent: surface }
  );
  return { doc, connector };
}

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

describe("the orthogonal line's custom route", () => {
  // The reader's own route (the two runs the drag leaves): the stub points
  // (-232, 0) / (232, 0) with the bends over them.
  const BENDS: [number, number][] = [
    [-232, -60],
    [232, -60],
  ];

  it("draws the stored bends between the stub points", () => {
    const { doc, connector } = scene(BENDS);
    expect(routeOf(doc, connector)).toBe("M -250 0 L -232 0 L -232 -60 L 232 -60 L 232 0 L 250 0");
  });

  it("stands the automatic avoidance off over the stored bends (the reader's route)", () => {
    const blocker = { x: 0, y: 0, w: 100, h: 100 };
    const auto = scene([], blocker);
    const custom = scene([[-100, 0]], blocker);
    // The auto route detours around the blocker; the stored bends pin the line
    // through it — the custom route is drawn as set (the collinear bend
    // simplifies away: the route stands straight through the figure).
    expect(routeOf(auto.doc, auto.connector)).not.toBe("M -250 0 L 250 0");
    expect(routeOf(custom.doc, custom.connector)).toBe("M -250 0 L 250 0");
  });

  it("moves the dragged run in the live stand", () => {
    const { doc, connector } = scene(BENDS);
    // The route's vertices: [a, aOut, (-232,-60), (232,-60), bIn, b]; the run
    // over the indices 2→3 stands the moved one (the horizontal run down by
    // 20 canvas px).
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      segmentDrag: { connectorId: connector, index: 2, delta: 20 },
    };
    // Both ends of the run take the new y (the neighbouring vertical runs
    // stretch — the drawio contract).
    expect(routeOf(doc, connector, live)).toBe("M -250 0 L -232 0 L -232 -40 L 232 -40 L 232 0 L 250 0");
  });

  it("curved lines ignore the stored bends", () => {
    const { doc, connector } = scene(BENDS);
    doc.updateBlock(connector, { variant: "curved" } as never);
    expect(routeOf(doc, connector).startsWith("M -250 0 C ")).toBe(true);
  });
});
