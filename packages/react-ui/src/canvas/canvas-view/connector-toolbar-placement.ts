import { canvasToScreen } from "../viewport";
import { type Route, routeCollisionScore, routePieces } from "./connector-toolbar-route";
import { TOOLBAR_OFFSET_PX } from "./constants";
import type { ToolbarSize } from "./toolbar-placement";

type Point = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };

function routeBounds(path: string, handles: Point[], zoom: number, pan: Point, radius: number): Bounds {
  const numbers = (path.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const points = [...handles];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i]!, y: numbers[i + 1]! });
  const bounds = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const point of points) {
    const screen = canvasToScreen(point, zoom, pan);
    bounds.left = Math.min(bounds.left, screen.x - radius);
    bounds.right = Math.max(bounds.right, screen.x + radius);
    bounds.top = Math.min(bounds.top, screen.y - radius);
    bounds.bottom = Math.max(bounds.bottom, screen.y + radius);
  }
  return bounds;
}

function placeConnectorToolbar(
  mid: Point,
  bounds: Bounds,
  viewport: ToolbarSize,
  toolbar: ToolbarSize,
  route?: Route
): Point & { collision: boolean } {
  const gap = TOOLBAR_OFFSET_PX;
  const candidates = [
    { x: mid.x - toolbar.width / 2, y: bounds.top - gap - toolbar.height },
    { x: mid.x - toolbar.width / 2, y: bounds.bottom + gap },
    { x: bounds.left - gap - toolbar.width, y: mid.y - toolbar.height / 2 },
    { x: bounds.right + gap, y: mid.y - toolbar.height / 2 },
  ];
  const clamp = (value: number, size: number, limit: number) =>
    Math.min(Math.max(value, -limit / 2), Math.max(-limit / 2, limit / 2 - size));
  const clamped = candidates.map(({ x, y }) => ({
    x: clamp(x, toolbar.width, viewport.width),
    y: clamp(y, toolbar.height, viewport.height),
  }));
  const separation = ({ x, y }: Point) =>
    Math.max(bounds.left - (x + toolbar.width), x - bounds.right, bounds.top - (y + toolbar.height), y - bounds.bottom);
  const free = clamped.find((point) => separation(point) >= gap);
  if (free) return { ...free, collision: false };
  if (!route) return { ...clamped.reduce((a, b) => (separation(b) > separation(a) ? b : a)), collision: false };
  const geometry = routePieces(route);
  const seats = [...clamped];
  for (let row = 0; row <= 8; row++) {
    for (let column = 0; column <= 8; column++) {
      seats.push({
        x: -viewport.width / 2 + (Math.max(0, viewport.width - toolbar.width) * column) / 8,
        y: -viewport.height / 2 + (Math.max(0, viewport.height - toolbar.height) * row) / 8,
      });
    }
  }
  let best = seats[0]!;
  let bestScore = Infinity;
  for (const seat of seats) {
    const score = routeCollisionScore(
      { left: seat.x, right: seat.x + toolbar.width, top: seat.y, bottom: seat.y + toolbar.height },
      geometry,
      route.radius
    );
    if (score < bestScore) {
      best = seat;
      bestScore = score;
      if (score === 0) break;
    }
  }
  return { ...best, collision: bestScore > 0 };
}

export { placeConnectorToolbar, routeBounds };
