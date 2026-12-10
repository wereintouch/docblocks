import { canvasToScreen } from "../viewport";

type Point = { x: number; y: number };
type Route = { path: string; handles: Point[]; zoom: number; pan: Point; radius: number };
type Rect = { left: number; right: number; top: number; bottom: number };
type Piece = { a: Point; b: Point; bounds?: Rect };

function box(points: Point[]): Rect {
  const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const point of points) {
    bounds.left = Math.min(bounds.left, point.x);
    bounds.right = Math.max(bounds.right, point.x);
    bounds.top = Math.min(bounds.top, point.y);
    bounds.bottom = Math.max(bounds.bottom, point.y);
  }
  return bounds;
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function curvePieces(a: Point, b: Point, c: Point, d: Point, depth: number, pieces: Piece[]): void {
  if (depth === 0) {
    pieces.push({ a, b: d, bounds: box([a, b, c, d]) });
    return;
  }
  const ab = midpoint(a, b),
    bc = midpoint(b, c),
    cd = midpoint(c, d);
  const abc = midpoint(ab, bc),
    bcd = midpoint(bc, cd),
    center = midpoint(abc, bcd);
  curvePieces(a, ab, abc, center, depth - 1, pieces);
  curvePieces(center, bcd, cd, d, depth - 1, pieces);
}

function routePieces(route: Route): { pieces: Piece[]; handles: Point[] } {
  const tokens = route.path.match(/[MLCmlc]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? [];
  const pieces: Piece[] = [];
  const screen = (point: Point) => canvasToScreen(point, route.zoom, route.pan);
  let current = { x: 0, y: 0 };
  let command = "";
  let i = 0;
  while (i < tokens.length) {
    if (/^[MLCmlc]$/.test(tokens[i]!)) command = tokens[i++]!;
    const count = command.toUpperCase() === "C" ? 3 : 1;
    if (!command || i + count * 2 > tokens.length) break;
    const points: Point[] = [];
    for (let j = 0; j < count; j++) {
      const x = Number(tokens[i++]!),
        y = Number(tokens[i++]!);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { pieces, handles: route.handles.map(screen) };
      points.push({
        x: x + (command === command.toLowerCase() ? current.x : 0),
        y: y + (command === command.toLowerCase() ? current.y : 0),
      });
    }
    if (command.toUpperCase() === "C")
      curvePieces(screen(current), screen(points[0]!), screen(points[1]!), screen(points[2]!), 4, pieces);
    else if (command.toUpperCase() === "L") pieces.push({ a: screen(current), b: screen(points[0]!) });
    current = points[count - 1]!;
    if (command === "M") command = "L";
    if (command === "m") command = "l";
  }
  return { pieces, handles: route.handles.map(screen) };
}

function segmentHits(a: Point, b: Point, rect: Rect): boolean {
  let low = 0,
    high = 1;
  for (const [origin, delta, min, max] of [
    [a.x, b.x - a.x, rect.left, rect.right],
    [a.y, b.y - a.y, rect.top, rect.bottom],
  ]) {
    if (delta === 0) {
      if (origin! < min! || origin! > max!) return false;
    } else {
      const t1 = (min! - origin!) / delta!,
        t2 = (max! - origin!) / delta!;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
      if (low > high) return false;
    }
  }
  return true;
}

function routeCollisionScore(rect: Rect, geometry: ReturnType<typeof routePieces>, radius: number): number {
  let score = 0;
  for (const handle of geometry.handles) {
    const dx = Math.max(rect.left - handle.x, 0, handle.x - rect.right);
    const dy = Math.max(rect.top - handle.y, 0, handle.y - rect.bottom);
    if (dx * dx + dy * dy <= radius * radius) score += 1000;
  }
  for (const piece of geometry.pieces) {
    if (piece.bounds) {
      const b = piece.bounds;
      if (b.left <= rect.right && b.right >= rect.left && b.top <= rect.bottom && b.bottom >= rect.top) score++;
    } else if (segmentHits(piece.a, piece.b, rect)) score++;
  }
  return score;
}

export { routeCollisionScore, routePieces };
export type { Route };
