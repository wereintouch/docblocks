// @vitest-environment jsdom
// The orthogonal connector's FIXED sectors (the sector's model): the
// carrier line's absolute stand over the obstacles (the absolute's stand), the dead's
// (the extent ≤ 0) report over the geometry, the live parallel's drag
// (the dragged run's line's shift — the auto's links' re-routing), the NEW
// sector's stand over the auto run (the first's fix), and the label's seat
// (the line's own resolved geometry's mid — the chip never off the drawn
// line).
import { describe, expect, it } from "vitest";

import type { CanvasSession } from "../src/canvas/viewport";
import { EMPTY_SESSION, geometryOf, scene } from "./connector-sector.helpers";

describe("the fixed sector's route", () => {
  // The horizontal sector over y = 40 (the extent's stand over the fix's
  // moment — the solver's re-solution stretches it to the line's full span).
  const SECTOR = [{ axis: "h", offset: 40, from: [-10, 40], to: [10, 40] }];

  it("stands the fixed run over its carrier line (the auto's links' drops)", () => {
    const { doc, connector } = scene({ sectors: SECTOR });
    const geometry = geometryOf(doc, connector);
    expect(geometry.path).toBe("M -250 0 L -230 0 L -230 40 L 230 40 L 230 0 L 250 0");
    expect(geometry.deadSectors).toEqual([]);
  });

  it("stands the fixed run OVER the obstacle (the absolute's stand; the auto's detour off)", () => {
    const blocker = { x: 0, y: 0, w: 100, h: 100 };
    const fixed = scene({ sectors: SECTOR }, blocker);
    const auto = scene({}, blocker);
    // The auto's route detours the blocker (the y = 40's crossing stands
    // rejected); the fixed's run stands drawn over it — the user's intent's
    // absolute stand (the auto's links' drops stay clear: the x = ±230's
    // columns stand off the blocker's x −50..50).
    expect(geometryOf(fixed.doc, fixed.connector).path).toBe("M -250 0 L -230 0 L -230 40 L 230 40 L 230 0 L 250 0");
    expect(geometryOf(auto.doc, auto.connector).path).not.toBe("M -250 0 L -230 0 L -230 40 L 230 40 L 230 0 L 250 0");
  });

  it("stands the reversed sector ALIVE (the extent's unsigned stand)", () => {
    // The from -> to runs RIGHT-TO-LEFT, the route's run left-to-right:
    // the carrier's line is undirected (the fix locks the line, not the
    // direction) — the unsigned extent stands the alive's stand, the route
    // passes the line in the stored extent's reverse.
    const { doc, connector } = scene({ sectors: [{ axis: "h", offset: 40, from: [10, 40], to: [-10, 40] }] });
    const geometry = geometryOf(doc, connector);
    expect(geometry.deadSectors).toEqual([]);
    expect(geometry.path).toBe("M -250 0 L -230 0 L -230 40 L 230 40 L 230 0 L 250 0");
  });

  it("maps the dead's index over the lenient parse (the malformed's drop's parity)", () => {
    // The malformed's entry (the index 0) stands the wire's corrupt's stand
    // (the strict validator's drop over the write — the raw's path over the
    // peer's older build): the lenient read's drop, the solver's dead's
    // index (the parsed list's order) maps back to the stored 1. The v
    // sector over x = -230 (the start's stub's column) stands the corners'
    // merge's dead (the entry's landing over the h line's corner — the
    // zero's extent).
    const { doc, connector } = scene({});
    doc.raw.transact(() => {
      const block = doc.raw.getMap("blocks").get(connector) as unknown as { get: (key: string) => unknown } | undefined;
      (block?.get("attrs") as { set: (key: string, value: unknown) => void } | undefined)?.set("sectors", [
        { bogus: true },
        { axis: "v", offset: -230, from: [-230, 10], to: [-230, 50] },
        { axis: "h", offset: 0, from: [-10, 0], to: [10, 0] },
      ]);
    });
    expect(geometryOf(doc, connector).deadSectors).toEqual([1]);
    // The v's splice's stand: the straight's route (the port's row's — the
    // stub's points' collapse over the drawn's path).
    expect(geometryOf(doc, connector).path).toBe("M -250 0 L 250 0");
  });

  it("stands the straight / curved variant's sectors ignored (the variant's context)", () => {
    const { doc, connector } = scene({ sectors: SECTOR, variant: "straight" });
    expect(geometryOf(doc, connector).path).toBe("M -250 0 L 250 0");
    expect(geometryOf(doc, connector).deadSectors).toEqual([]);
  });
});

describe("the live parallel's drag over the sector's line", () => {
  const SECTOR = [{ axis: "h", offset: 40, from: [-10, 40], to: [10, 40] }];

  it("shifts the dragged sector's carrier line (the auto's links' re-route)", () => {
    const { doc, connector } = scene({ sectors: SECTOR });
    // The route's vertices: [a, aOut, (−230,40), (230,40), bIn, b] — the run
    // over the index 2 (the fixed's piece) stands the dragged one.
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      segmentDrag: { connectorId: connector, index: 2, delta: 20 },
    };
    // The line stands over y = 60 (the 20-px's shift); the links' drops stand
    // the same columns (the corners slide over the line).
    expect(geometryOf(doc, connector, live).path).toBe("M -250 0 L -230 0 L -230 60 L 230 60 L 230 0 L 250 0");
  });

  it("stands the NEW sector over the auto run (the first's fix's stand)", () => {
    // The auto's line (the straight's stand over the same-y ports): the
    // run over the index 1 (the aOut -> bIn's span) stands the dragged one
    // — no stored sector over its line: the NEW sector's stand.
    const { doc, connector } = scene({});
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      segmentDrag: { connectorId: connector, index: 1, delta: 20 },
    };
    expect(geometryOf(doc, connector, live).path).toBe("M -250 0 L -230 0 L -230 20 L 230 20 L 230 0 L 250 0");
  });
});

describe("the label's seat (the line's own resolved geometry's mid — the chip never off the drawn line)", () => {
  const SECTOR = [{ axis: "h", offset: 40, from: [-10, 40], to: [10, 40] }];

  it("stands the sector's line's own mid over the committed line (the fixed's run's span)", () => {
    const { doc, connector } = scene({ sectors: SECTOR });
    const geometry = geometryOf(doc, connector);
    // The longest run stands the fixed's span (the y = 40's line over ±230)
    // — the seat's stand (the chip never floats off the drawn line).
    expect(geometry.mid).toEqual({ x: 0, y: 40 });
  });

  it("follows the line over the parallel's drag (the live's sector's mid)", () => {
    const { doc, connector } = scene({ sectors: SECTOR });
    const live: CanvasSession = {
      ...EMPTY_SESSION,
      segmentDrag: { connectorId: connector, index: 2, delta: 20 },
    };
    // The dragged line's stand over y = 60: the seat's stand (the chip
    // follows the line's live's rebuild — the committed's mid stands frozen).
    expect(geometryOf(doc, connector, live).mid).toEqual({ x: 0, y: 60 });
    expect(geometryOf(doc, connector).mid).toEqual({ x: 0, y: 40 });
  });
});
