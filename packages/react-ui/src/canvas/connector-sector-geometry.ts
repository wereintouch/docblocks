/** The connector line's FIXED sectors' resolution (the sector's model):
 * the lenient read over the stored `attrs.sectors` (the malformed entry's
 * drop — the wire's corrupt's stand; the validator's shape's parity), the
 * dead's indexes' map over the parsed list's order (the malformed's
 * drop's stand — the stored index's map over the back), and the route's
 * geometry over the solver: the carrier lines' absolute stand over the
 * obstacles, the auto's links' re-routing (the boundary's corners slide
 * over the lines). The in-flight parallel's drag stands the dragged
 * run's sector's carrier line shifted by the delta (the auto run's
 * stand — the NEW sector's stand: the fix's moment's from / to, the
 * commit's conversion's stand). `null` over the non-orthogonal's
 * variant, the `points` legacy stand (the stored bends' priority — the
 * old line's current mode over the next commit's conversion), and the
 * pure AUTO line (no fixed sectors, no live drag — the legacy auto
 * route's stand, the port's stubs + the obstacles' avoidance). */
import type { Box } from "../canvas";
import type { SectorLine } from "./geometry";
import { draggedSectorsOf, routePathOf, sectorRouteOf } from "./geometry";
import type { ConnectorPath, EndpointPoint } from "./geometry";

/** The stored sector's parsed entry (the solver's line + the STORED
 * index — the dead's map over the back). */
interface SectorEntry {
  line: SectorLine;
  index: number;
}

/** The lenient's parse over `attrs.sectors` (the orthogonal's variant
 * only — the other's variant's sectors' stand ignored, the variant's
 * switch's drop; the absent attr stands none). */
function parseSectorEntries(sectors: unknown, variant: string): SectorEntry[] {
  const entries: SectorEntry[] = [];
  if (variant !== "orthogonal" || !Array.isArray(sectors)) return entries;
  for (let index = 0; index < sectors.length; index += 1) {
    const item = sectors[index];
    if (item === null || typeof item !== "object") continue;
    const { axis, offset, from, to } = item as {
      axis?: unknown;
      offset?: unknown;
      from?: unknown;
      to?: unknown;
    };
    if ((axis !== "h" && axis !== "v") || typeof offset !== "number" || !Number.isFinite(offset)) continue;
    if (!Array.isArray(from) || from.length !== 2 || !Array.isArray(to) || to.length !== 2) continue;
    if (![from[0], from[1], to[0], to[1]].every((c) => typeof c === "number" && Number.isFinite(c))) continue;
    entries.push({
      line: {
        axis,
        offset,
        from: { x: from[0] as number, y: from[1] as number },
        to: { x: to[0] as number, y: to[1] as number },
      },
      index,
    });
  }
  return entries;
}

/** The solver's dead's indexes over the STORED list (the parsed list's
 * order's map — the malformed's drop's stand). */
function deadIndexesOf(entries: readonly SectorEntry[], dead: readonly number[]): number[] {
  return dead.map((index) => entries[index]?.index ?? -1).filter((index) => index >= 0);
}

/** The FIXED sectors' geometry (the new model's stand): `null` over the
 * pure AUTO line (the legacy auto route's stand — the solver stands over
 * the sectors' data or the drag's NEW sector only). */
function sectorRouteGeometryOf(args: {
  entries: readonly SectorEntry[];
  segment: { index: number; delta: number } | null;
  startDraw: EndpointPoint;
  endDraw: EndpointPoint;
  obstacles: readonly Box[];
}): { path: ConnectorPath; dead: number[] } | null {
  const { entries, segment, startDraw, endDraw, obstacles } = args;
  if (entries.length === 0 && segment === null) return null;
  const sectorLines = entries.map((entry) => entry.line);
  if (segment === null) {
    const result = sectorRouteOf(startDraw, endDraw, sectorLines, obstacles);
    return { path: routePathOf(result.points, endDraw), dead: deadIndexesOf(entries, result.dead) };
  }
  const base = sectorRouteOf(startDraw, endDraw, sectorLines, obstacles);
  const candidates = draggedSectorsOf(sectorLines, base.points, segment.index, segment.delta);
  return {
    path: routePathOf(sectorRouteOf(startDraw, endDraw, candidates, obstacles).points, endDraw),
    dead: [],
  };
}

export { parseSectorEntries, sectorRouteGeometryOf };
export type { SectorEntry };
