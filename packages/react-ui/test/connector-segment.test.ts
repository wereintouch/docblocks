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
  // The route: the port's stub runs stand the port-adjacent run's pick
  // (the press at the line's start / end drags the line as near the figure).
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
    // The port attachment runs stand the port-adjacent run's pick (the
    // line's start / end stands the line's drag as near the figure).
    expect(nearestSegmentOf(ROUTE, { x: -9, y: 0 }, 8)).toBe(1);
    expect(nearestSegmentOf(ROUTE, { x: 209, y: 100 }, 8)).toBe(3);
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
  // (-230, 0) / (230, 0) with the bends over them.
  const BENDS: [number, number][] = [
    [-230, -60],
    [230, -60],
  ];

  it("draws the stored bends between the stub points", () => {
    const { doc, connector } = scene(BENDS);
    expect(routeOf(doc, connector)).toBe("M -250 0 L -230 0 L -230 -60 L 230 -60 L 230 0 L 250 0");
  });

  it("stands the automatic avoidance off over the stored bends (the reader's route)", () => {
    const blocker = { x: 0, y: 0, w: 100, h: 100 };
    const auto = scene([], blocker);
    const custom = scene([[-100, 0]], blocker);
    // The auto route detours around the blocker; the stored bends pin the line
    // through it — the custom route is drawn as set (the collinear bend stands
    // the drawn stand's own vertex — the route stands straight through the
    // figure).
    expect(routeOf(auto.doc, auto.connector)).not.toBe("M -250 0 L 250 0");
    expect(routeOf(custom.doc, custom.connector)).toBe("M -250 0 L 250 0");
  });

  it("moves the dragged run in the live stand", () => {
    const { doc, connector } = scene(BENDS);
    // The route's vertices: [a, aOut, (-230,-60), (230,-60), bIn, b]; the run
    // over the indices 2→3 stands the moved one (the horizontal run down by
    // 20 canvas px).
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      segmentDrag: { connectorId: connector, index: 2, delta: 20 },
    };
    // Both ends of the run take the new y (the neighbouring vertical runs
    // stretch — the drawio contract).
    expect(routeOf(doc, connector, live)).toBe("M -250 0 L -230 0 L -230 -40 L 230 -40 L 230 0 L 250 0");
  });

  it("curved lines ignore the stored bends", () => {
    const { doc, connector } = scene(BENDS);
    doc.updateBlock(connector, { variant: "curved" } as never);
    expect(routeOf(doc, connector).startsWith("M -250 0 C ")).toBe(true);
  });

  it("re-orthogonalizes the attachment runs over the moved shape (the bends keep their world position)", () => {
    const { doc, connector } = scene(BENDS);
    expect(routeOf(doc, connector)).toBe("M -250 0 L -230 0 L -230 -60 L 230 -60 L 230 0 L 250 0");

    // The end's shape's move east by 50: the anchor (250, 0) -> (300, 0),
    // the stub point (230, 0) -> (280, 0). The bend (230, -60) holds its
    // world position; the end's attachment run (230, -60) -> (280, 0)
    // would stand the DIAGONAL without the re-orth — the corner's insert
    // (280, -60) keeps the middle run's line (y = -60) and the approach's
    // stub's column (x = 280) — the line stays right-angled at the figure.
    const blocks = doc.toJSON().blocks;
    const rightId = Object.keys(blocks).find((id) => blocks[id]?.geometry?.x === 300);
    if (rightId === undefined) throw new Error("the right shape stands absent");
    doc.setGeometry(rightId, { x: 350, y: 0, w: 100, h: 100 });
    expect(routeOf(doc, connector)).toBe("M -250 0 L -230 0 L -230 -60 L 280 -60 L 280 0 L 300 0");
  });

  it("re-orthogonalizes the start's attachment run over the moved shape (the exit along the port's normal)", () => {
    const { doc, connector } = scene(BENDS);

    // The start's shape's move west by 50: the anchor (−250, 0) -> (−300, 0),
    // the stub point (−230, 0) -> (−280, 0). The bend (−230, −60) holds;
    // the start's run (−280, 0) -> (−230, −60) would stand the DIAGONAL —
    // the corner's insert (−280, −60) keeps the exit at the stub's column
    // (the east port's normal's axis) — no diagonal piece at the start's
    // figure.
    const blocks = doc.toJSON().blocks;
    const leftId = Object.keys(blocks).find((id) => blocks[id]?.geometry?.x === -300);
    if (leftId === undefined) throw new Error("the left shape stands absent");
    doc.setGeometry(leftId, { x: -350, y: 0, w: 100, h: 100 });
    expect(routeOf(doc, connector)).toBe("M -300 0 L -280 0 L -280 -60 L 230 -60 L 230 0 L 250 0");
  });

  it("the start's notch's route stands no backtrack's spike over the moved shape", () => {
    // The reader's own route over the start's run's parallel drag's commit
    // (the notch: the jog's vertex, the run's end, the port's line's point).
    const { doc, connector } = scene([
      [-230, 40],
      [0, 40],
      [0, 0],
    ]);
    expect(routeOf(doc, connector)).toBe("M -250 0 L -230 0 L -230 40 L 0 40 L 0 0 L 250 0");

    // The start's shape's move east by 50 (past the notch's line): the
    // stub's column (−180) stands BEHIND the notch's stored vertex (−230);
    // the re-orth's corner (−180, 40) + the drawn stand's simplify shrink
    // the run to the stub's column — the 180°'s backtrack (the spike
    // along the line) stands off.
    const blocks = doc.toJSON().blocks;
    const leftId = Object.keys(blocks).find((id) => blocks[id]?.geometry?.x === -300);
    if (leftId === undefined) throw new Error("the left shape stands absent");
    doc.setGeometry(leftId, { x: -250, y: 0, w: 100, h: 100 });
    expect(routeOf(doc, connector)).toBe("M -200 0 L -180 0 L -180 40 L 0 40 L 0 0 L 250 0");

    // The end's shape's move west past the end's vertex: the end's run's
    // backtrack (230 -> 168 over the port's line) stands simplified too
    // (the line shrinks to the port, no spike).
    const rightId = Object.keys(blocks).find((id) => id !== leftId && blocks[id]?.type === "shape");
    if (rightId === undefined) throw new Error("the right shape stands absent");
    doc.setGeometry(rightId, { x: 200, y: 0, w: 100, h: 100 });
    expect(routeOf(doc, connector)).toBe("M -200 0 L -180 0 L -180 40 L 0 40 L 0 0 L 150 0");
  });
});
