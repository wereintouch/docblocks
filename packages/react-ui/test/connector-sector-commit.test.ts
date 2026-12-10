// @vitest-environment jsdom
// The orthogonal connector's sectors' commit (the sector's model): the
// parallel's drag's release stands the sectors' write + the points' drop
// (the conversion of the old line's `points`, the dead's sector's
// prune), and the figure's gesture's release stands the dead's sectors'
// data's prune (the extent ≤ 0's stand).
import { describe, expect, it } from "vitest";

import { nearestSegmentOf } from "../src/canvas/connector-segment";
import { createSegmentSessions } from "../src/canvas/viewport/session-segment";
import { createShapeSessions } from "../src/canvas/viewport/session-shape";
import { createViewportStore } from "../src/canvas/viewport/viewport-store";
import { geometryOf, scene } from "./connector-sector.helpers";
import type { TestDoc } from "./connector-sector.helpers";

describe("the commit (the sectors' write + the points' drop)", () => {
  const store = () => createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
  const attrsOf = (doc: TestDoc, id: string): Record<string, unknown> => {
    const block = doc.getBlock(id)!;
    if (block === null || block.type !== "connector") throw new Error("the connector stands absent");
    return block.attrs as unknown as Record<string, unknown>;
  };

  it("converts the old line's `points` over the next commit (the conversion's stand)", () => {
    // The legacy line: the stored bends (the y = −60's run). The drag over
    // the run (a 20-px down shift) commits the SECTORS (the
    // drag's run stands the fixed's sector), the `points` stand dropped.
    const { doc, connector } = scene({
      points: [
        [-232, -60],
        [232, -60],
      ],
    });
    const sessions = createSegmentSessions(store(), doc);
    const index = nearestSegmentOf(geometryOf(doc, connector).points, { x: 0, y: -60 }, 8);
    expect(index).not.toBeNull();
    sessions.beginConnectorSegment(connector, index!, "y", { x: 0, y: -60 });
    sessions.moveConnectorSegment({ x: 0, y: -40 });
    sessions.endConnectorSegment();
    const attrs = attrsOf(doc, connector);
    expect(attrs.points).toBeUndefined();
    expect(attrs.sectors).toEqual([{ axis: "h", offset: -40, from: [-230, -40], to: [230, -40] }]);
  });

  it("prunes the dead stored sector over the commit (the extent's collapse's stand)", () => {
    // The two parallel stored sectors (the y = 40's + the y = −40's): the
    // far sector's extent collapses to 0 over the solution (the junction's
    // column stands the target's own) — the dead's prune (the extent ≤ 0's
    // stand)
    // stands already over the committed geometry (the chain's order's
    // selection stands the key's winner: the y = −40's line, the y = 40's
    // dead's report). The drag over the live's run (the 20-px's up shift)
    // commits the fresh's line + extent; the dead's stand leaves the data.
    const { doc, connector } = scene({
      sectors: [
        { axis: "h", offset: 40, from: [-10, 40], to: [10, 40] },
        { axis: "h", offset: -40, from: [-10, -40], to: [10, -40] },
      ],
    });
    expect(geometryOf(doc, connector).deadSectors).toEqual([0]);
    const sessions = createSegmentSessions(store(), doc);
    // The committed route's live's run stands the y = −40's (the run's
    // index 2) — the drag stands its 20-px's up shift (the y = −20's line).
    sessions.beginConnectorSegment(connector, 2, "y", { x: 0, y: -40 });
    sessions.moveConnectorSegment({ x: 0, y: -20 });
    sessions.endConnectorSegment();
    const attrs = attrsOf(doc, connector);
    expect(attrs.points).toBeUndefined();
    expect(attrs.sectors).toEqual([{ axis: "h", offset: -20, from: [-230, -20], to: [230, -20] }]);
  });

  it("converts the auto run's drag into the NEW sector, the stored one's extent re-derived (the conversion's stand)", () => {
    // The stored sector (the vertical's over x = 0, the same-y ports): the
    // extent's collapse stands the dead's stand over the committed geometry
    // (the route stands stitched to the auto's straight). The drag over the
    // straight's run (the NEW sector's stand) commits the fresh's sector;
    // the stored one stands REVIVED (the corner over its line grants the
    // extent) — its extent stands re-derived over the committed route's
    // span.
    const { doc, connector } = scene({
      sectors: [{ axis: "v", offset: 0, from: [0, -100], to: [0, 100] }],
    });
    const sessions = createSegmentSessions(store(), doc);
    sessions.beginConnectorSegment(connector, 1, "y", { x: 0, y: 0 });
    sessions.moveConnectorSegment({ x: 0, y: 20 });
    sessions.endConnectorSegment();
    const attrs = attrsOf(doc, connector);
    expect(attrs.points).toBeUndefined();
    // The list stands the route's PATH order (the chain's order's winner's
    // h sector's run over the route's earlier position — the solver's
    // traversal's order's convergence).
    expect(attrs.sectors).toEqual([
      { axis: "h", offset: 20, from: [-230, 20], to: [0, 20] },
      { axis: "v", offset: 0, from: [0, 0], to: [0, 20] },
    ]);
  });
});

describe("the figure's release's prune (the extent ≤ 0's stand over the move)", () => {
  it("prunes the dead sectors over the moved's geometry (the one transact's parity)", () => {
    // The vertical sector over x = 0 (the same-y ports): the entry's and the
    // exit's land at the same point (the extent = 0) — the dead's stand over
    // the committed geometry. The figure's move's release stands the data's
    // prune (the sector's leave).
    const { doc, left, connector } = scene({
      sectors: [{ axis: "v", offset: 0, from: [0, -100], to: [0, 100] }],
    });
    expect(geometryOf(doc, connector).deadSectors).toEqual([0]);
    const viewport = createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
    const sessions = createShapeSessions(viewport, doc);
    sessions.beginMove([left], 0, 0);
    sessions.moveDrag(10, 0);
    sessions.endMove();
    const block = doc.getBlock(connector)!;
    if (block === null || block.type !== "connector") throw new Error("the connector stands absent");
    expect((block.attrs as unknown as Record<string, unknown>).sectors).toBeUndefined();
  });
});
