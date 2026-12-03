// The orthogonal connector's fixed-sectors' scene's helpers (shared over
// the geometry's and the commit's specs): the two shapes + the orthogonal
// line between their east / west ports (the optional stored sectors, the
// old `points`, the blocker's box) + the geometry's read over the doc.
import { createDoc } from "docblocks-core";

import { connectorLineGeometryOf } from "../src/canvas/connector-line-geometry";
import type { CanvasSession } from "../src/canvas/viewport";

const CREATED_AT = "2026-12-01T00:00:00.000Z";

type TestDoc = ReturnType<typeof createDoc>;

const EMPTY_SESSION: CanvasSession = {
  movePreview: null,
  resizePreview: null,
  endpointDrag: null,
  endpointPreview: null,
  segmentDrag: null,
};

interface Scene {
  doc: TestDoc;
  surface: string;
  left: string;
  right: string;
  connector: string;
}

/** The two shapes + the orthogonal line between their east / west ports;
 * the optional stored sectors (the new model) / the old `points` (the
 * legacy's stand) + the blocker's box. */
function scene(attrs: Record<string, unknown> = {}, blocker?: { x: number; y: number; w: number; h: number }): Scene {
  const doc = createDoc({ id: "connector-sectors", createdAt: CREATED_AT });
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
      ...attrs,
    } as never,
    { parent: surface }
  );
  return { doc, surface, left, right, connector };
}

function geometryOf(
  doc: TestDoc,
  connector: string,
  session: CanvasSession = EMPTY_SESSION
): NonNullable<ReturnType<typeof connectorLineGeometryOf>> {
  const block = doc.getBlock(connector);
  if (block === null || block.type !== "connector") throw new Error("the connector stands absent");
  const parent = doc.getChildren(doc.meta.id)[0]!;
  const children = doc.getChildren(parent);
  const blocks: Record<string, NonNullable<ReturnType<TestDoc["getBlock"]>>> = {};
  for (const id of children) {
    const child = doc.getBlock(id);
    if (child !== null) blocks[id] = child;
  }
  const geometry = connectorLineGeometryOf(connector, block, children, blocks, session);
  if (geometry === null) throw new Error("the geometry stands unresolvable");
  return geometry;
}

export { CREATED_AT, EMPTY_SESSION, geometryOf, scene };
export type { Scene, TestDoc };
