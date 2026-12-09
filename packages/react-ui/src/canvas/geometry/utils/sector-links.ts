/**
 * The fixed-sectors' links' machinery (the sector's model's building
 * blocks): the sector's carrier's line (the axis + the offset) + the
 * extent's helpers (the dead's detection, the route's crossing's
 * parameter), the absolute's lines (the fixed's extensions + the stub's —
 * a run over them stands the no-hit-test), the drop's candidate's columns
 * (the canonical's first, the obstacle's near's edges, the detour's), and
 * the auto's links (the cursor → the line's / the point's connection over
 * the clear's candidates — the length's parity, the first clear's stand).
 */
import { snapGrid } from "../../grid";
import { ORTHO_AVOID_MARGIN_PX, ORTHO_DETOUR_PX } from "../constants";
import type { Box, RoutePoint } from "../models";
import { topKSpanEdges } from "./obstacles";
import { routeHitsObstacles } from "./route";

/** The fixed's sector (the data's shape): the carrier's line (the axis +
 * the offset) + the extent over the fix's moment (the from → the to — the
 * extent's sign's orientation). */
interface SectorLine {
  axis: "h" | "v";
  offset: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/** The absolute's line (the fixed's extension + the stub's): a run over
 * it stands the no-hit-test (the user's data over the obstacle). */
interface AbsLine {
  axis: "h" | "v";
  coord: number;
}

const pt = (p: { x: number; y: number }): RoutePoint => ({ x: p.x, y: p.y });

/** The route's points without the consecutive duplicates (the zero run's
 * collapse — the vertex's own identity kept). */
function dedupPoints(points: readonly RoutePoint[]): RoutePoint[] {
  const result: RoutePoint[] = [];
  for (const p of points) {
    const last = result[result.length - 1];
    if (last !== undefined && last.x === p.x && last.y === p.y) continue;
    result.push(p);
  }
  return result;
}

/** The sector's run (the entry → the exit) over the UNSIGNED length —
 * the line is undirected (the drag's fix locks the carrier's line, not
 * the travel's direction): a sector stands dead only when its boundary's
 * corners coincide (the length ≤ 0 — the merge), never over the travel's
 * direction vs the stored extent's orientation. */
function extentOf(s: SectorLine, entry: RoutePoint, exit: RoutePoint): number {
  return s.axis === "h" ? Math.abs(exit.x - entry.x) : Math.abs(exit.y - entry.y);
}

/**
 * The line's CROSSING parameter over the start→end chord (the route's
 * traversal's order): the parameter `t` where the straight aOut→bIn chord
 * crosses the carrier's line (the `t` < 0's lines stand the entry's side,
 * the `t` > 1's the exit's side). The degenerate chord (the parallel's
 * stand) stands the no-order stand (0.5 — the stable sort's tie keeps the
 * stored's order).
 */
function crossParam(s: SectorLine, aOut: RoutePoint, bIn: RoutePoint): number {
  if (s.axis === "h") {
    const dy = bIn.y - aOut.y;
    if (dy === 0) return 0.5;
    return (s.offset - aOut.y) / dy;
  }
  const dx = bIn.x - aOut.x;
  if (dx === 0) return 0.5;
  return (s.offset - aOut.x) / dx;
}

/** The absolute's lines: the fixed's (the live's sectors) + the stub's
 * (the port's normal's line — the zero stub's stands none). */
function absoluteLines(
  live: readonly number[],
  sectors: readonly SectorLine[],
  a: { nx: number; ny: number },
  aOut: RoutePoint,
  b: { nx: number; ny: number },
  bIn: RoutePoint
): AbsLine[] {
  const abs: AbsLine[] = [];
  for (const idx of live) {
    const s = sectors[idx];
    if (s !== undefined) abs.push({ axis: s.axis, coord: s.offset });
  }
  if (a.nx !== 0) abs.push({ axis: "h", coord: aOut.y });
  else if (a.ny !== 0) abs.push({ axis: "v", coord: aOut.x });
  if (b.nx !== 0) abs.push({ axis: "h", coord: bIn.y });
  else if (b.ny !== 0) abs.push({ axis: "v", coord: bIn.x });
  return abs;
}

/** The segment's absolute stand (the straight run over an absolute's
 * line — the diagonal's stand impossible over the axis-aligned's
 * construction, the defensive's none). */
function isAbsolute(seg: readonly [RoutePoint, RoutePoint], abs: readonly AbsLine[]): boolean {
  const [p, q] = seg;
  if (p.x === q.x) return abs.some((l) => l.axis === "v" && l.coord === p.x);
  if (p.y === q.y) return abs.some((l) => l.axis === "h" && l.coord === p.y);
  return false;
}

/** The drop's candidate's columns (the auto's link's stand): the
 * canonical's first, then the obstacle's near's edges (the top-K's
 * stand), then the detour's columns (± the detour's px) — the dedup, the
 * (|Δ|, the value)'s order (the deterministic's stand). */
function dropCandidates(px: number, obstacles: readonly Box[]): number[] {
  const xs: number[] = [px];
  if (obstacles.length > 0) {
    const edges: number[] = [];
    for (const r of obstacles) {
      edges.push(r.x - r.w / 2 - ORTHO_AVOID_MARGIN_PX, r.x + r.w / 2 + ORTHO_AVOID_MARGIN_PX);
    }
    xs.push(...topKSpanEdges(edges, px, px, 8));
    xs.push(px - ORTHO_DETOUR_PX, px + ORTHO_DETOUR_PX);
  }
  const seen = new Set<number>();
  const uniq: number[] = [];
  for (const v of xs) {
    const r = snapGrid(v);
    if (seen.has(r)) continue;
    seen.add(r);
    uniq.push(r);
  }
  return uniq.sort((u, v) => Math.abs(u - px) - Math.abs(v - px) || u - v);
}

/** The link's clearness over the candidates' runs: the absolute's runs
 * stand the no-hit-test, the other's — the obstacle's hit's stand. */
function linkClear(
  from: RoutePoint,
  verts: readonly RoutePoint[],
  to: RoutePoint,
  abs: readonly AbsLine[],
  obstacles: readonly Box[]
): boolean {
  const all = [from, ...verts, to];
  for (let i = 0; i < all.length - 1; i += 1) {
    const p = all[i]!;
    const q = all[i + 1]!;
    if (p.x === q.x && p.y === q.y) continue;
    if (isAbsolute([p, q], abs)) continue;
    if (routeHitsObstacles([p, q], obstacles)) return false;
  }
  return true;
}

/**
 * The AUTO's link over the LINE: the drop from the `cursor` to the
 * sector's line (the entry's stand). The canonical's straight drop's
 * first, the detour's candidates over the drop's column / row (the
 * slide's over the previous's line — the absolute's extension). The
 * blocked at all's candidates stands the canonical (the crossing's
 * fallback). The output: the link's vertices (the cursor stands excluded,
 * the landing's over the line included) + the landing's point.
 */
function linkToLine(
  cursor: RoutePoint,
  s: SectorLine,
  abs: readonly AbsLine[],
  obstacles: readonly Box[]
): { verts: RoutePoint[]; land: RoutePoint } {
  if ((s.axis === "h" && cursor.y === s.offset) || (s.axis === "v" && cursor.x === s.offset)) {
    return { verts: [], land: pt(cursor) };
  }
  const candidates = dropCandidates(s.axis === "h" ? cursor.x : cursor.y, obstacles);
  for (const c of candidates) {
    const slide: RoutePoint = s.axis === "h" ? { x: c, y: cursor.y } : { x: cursor.x, y: c };
    const land: RoutePoint = s.axis === "h" ? { x: c, y: s.offset } : { x: s.offset, y: c };
    const verts = slide.x === cursor.x && slide.y === cursor.y ? [land] : [slide, land];
    if (linkClear(cursor, verts, land, abs, obstacles)) {
      return { verts, land: pt(land) };
    }
  }
  const land = s.axis === "h" ? { x: cursor.x, y: s.offset } : { x: s.offset, y: cursor.y };
  return { verts: [pt(land)], land: pt(land) };
}

/**
 * The AUTO's link over the POINT (the exit's stand): the run over the
 * last's line to the drop's start, the drop to the target's line / row,
 * the slide over the target's stub's line to the `target`. The
 * canonical's column / row = the target's own coordinate (the straight
 * drop's stand). The output: the vertices (the cursor stands excluded,
 * the target included) + the line's run's end (the drop's start — the
 * sector's run's extent's stand).
 */
function linkToPoint(
  cursor: RoutePoint,
  target: RoutePoint,
  s: SectorLine,
  abs: readonly AbsLine[],
  obstacles: readonly Box[]
): { verts: RoutePoint[]; onLine: RoutePoint } {
  if (s.axis === "h") {
    const candidates = dropCandidates(target.x, obstacles);
    for (const c of candidates) {
      const onLine: RoutePoint = { x: c, y: s.offset };
      const mid: RoutePoint = { x: c, y: target.y };
      const verts = dedupPoints([onLine, mid, pt(target)]);
      if (linkClear(cursor, verts, target, abs, obstacles)) {
        return { verts, onLine: pt(onLine) };
      }
    }
    const onLine = { x: target.x, y: s.offset };
    return { verts: dedupPoints([pt(onLine), pt(target)]), onLine: pt(onLine) };
  }
  const candidates = dropCandidates(target.y, obstacles);
  for (const c of candidates) {
    const onLine: RoutePoint = { x: s.offset, y: c };
    const mid: RoutePoint = { x: target.x, y: c };
    const verts = dedupPoints([onLine, mid, pt(target)]);
    if (linkClear(cursor, verts, target, abs, obstacles)) {
      return { verts, onLine: pt(onLine) };
    }
  }
  const onLine = { x: s.offset, y: target.y };
  return { verts: dedupPoints([pt(onLine), pt(target)]), onLine: pt(onLine) };
}

/** The next's junction's coordinate over the parallel's chain (the first
 * subsequent's perpendicular's line's offset, the target's own coordinate
 * over the chain's end) — the drop's canonical's column / row. */
function nextJunctionCoord(
  s: SectorLine,
  live: readonly number[],
  fromPos: number,
  sectors: readonly SectorLine[],
  target: RoutePoint
): number {
  for (let pos = fromPos; pos < live.length; pos += 1) {
    const n = sectors[live[pos]!];
    if (n !== undefined && n.axis !== s.axis) return n.offset;
  }
  return s.axis === "h" ? target.x : target.y;
}

export {
  absoluteLines,
  crossParam,
  dedupPoints,
  dropCandidates,
  extentOf,
  linkClear,
  linkToLine,
  linkToPoint,
  nextJunctionCoord,
  pt,
};

export type { SectorLine };
