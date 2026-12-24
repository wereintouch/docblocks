import { describe, expect, it } from "vitest";

import { placeConnectorToolbar, routeBounds } from "../src/canvas/canvas-view/connector-toolbar-placement";
import { routeCollisionScore, routePieces } from "../src/canvas/canvas-view/connector-toolbar-route";

const viewport = { width: 800, height: 600 };
const toolbar = { width: 300, height: 40 };

describe("connector toolbar placement", () => {
  it("keeps a short vertical connector and its handles clear", () => {
    const bounds = { left: -12, right: 12, top: -32, bottom: 32 };
    const placed = placeConnectorToolbar({ x: 0, y: 0 }, bounds, viewport, toolbar);
    expect(
      placed.y + toolbar.height <= bounds.top ||
        placed.y >= bounds.bottom ||
        placed.x + toolbar.width <= bounds.left ||
        placed.x >= bounds.right
    ).toBe(true);
    expect(placed.x).toBeGreaterThanOrEqual(-400);
    expect(placed.y).toBeGreaterThanOrEqual(-300);
  });

  it("keeps a horizontal route's toolbar centered above its midpoint", () => {
    const placed = placeConnectorToolbar(
      { x: 30, y: 0 },
      { left: -200, right: 200, top: -10, bottom: 10 },
      viewport,
      toolbar
    );
    expect(placed.x + toolbar.width / 2).toBe(30);
    expect(placed.y + toolbar.height).toBeLessThan(-10);
  });

  it("flips below near the top edge and clamps horizontally", () => {
    const bounds = { left: 260, right: 390, top: -290, bottom: -270 };
    const placed = placeConnectorToolbar({ x: 325, y: -280 }, bounds, viewport, toolbar);
    expect(placed.y).toBeGreaterThanOrEqual(bounds.bottom);
    expect(placed.x + toolbar.width).toBeLessThanOrEqual(400);
  });

  it("chooses the greatest separation when the route fills the viewport", () => {
    const bounds = { left: -390, right: 390, top: -290, bottom: 290 };
    const placed = placeConnectorToolbar({ x: 0, y: 0 }, bounds, viewport, toolbar);
    expect(placed.y).toBe(-300);
    expect(placed.x).toBe(-150);
  });

  it("finds a clear interior seat inside a viewport-sized U route", () => {
    const path = "M 390 -290 L -390 -290 L -390 290 L 390 290";
    const handles = [
      { x: 390, y: -290 },
      { x: 390, y: 290 },
    ];
    const bounds = routeBounds(path, handles, 1, { x: 0, y: 0 }, 12);
    const placed = placeConnectorToolbar({ x: 0, y: 290 }, bounds, viewport, toolbar, {
      path,
      handles,
      zoom: 1,
      pan: { x: 0, y: 0 },
      radius: 12,
    });
    expect(placed.x).toBeGreaterThan(-378);
    expect(placed.x + toolbar.width).toBeLessThan(378);
    expect(placed.y + toolbar.height).toBeLessThan(278);
    expect(placed.y).toBeGreaterThan(-278);
  });

  it("avoids a handle even when the route bounds cover the viewport", () => {
    const path = "M -390 -290 L -390 290 L 390 290 L 390 -290";
    const handles = [{ x: 0, y: -290 }];
    const bounds = routeBounds(path, handles, 1, { x: 0, y: 0 }, 12);
    const placed = placeConnectorToolbar({ x: 0, y: 0 }, bounds, viewport, toolbar, {
      path,
      handles,
      zoom: 1,
      pan: { x: 0, y: 0 },
      radius: 12,
    });
    const dx = Math.max(placed.x, 0, -placed.x - toolbar.width);
    const dy = Math.max(placed.y + 290, 0, -290 - placed.y - toolbar.height);
    expect(Math.hypot(dx, dy)).toBeGreaterThan(12);
  });

  it("detects a curved route crossing a toolbar while rejecting distant control points", () => {
    const geometry = routePieces({
      path: "M -200 0 C -200 -200 200 -200 200 0",
      handles: [],
      zoom: 1,
      pan: { x: 0, y: 0 },
      radius: 12,
    });
    expect(routeCollisionScore({ left: -20, right: 20, top: -160, bottom: -140 }, geometry, 12)).toBeGreaterThan(0);
    expect(routeCollisionScore({ left: -210, right: -190, top: -210, bottom: -190 }, geometry, 12)).toBe(0);
  });

  it("reports whether every sampled seat intersects the route", () => {
    const path = "M -500 0 L 500 0";
    const route = { path, handles: [], zoom: 1, pan: { x: 0, y: 0 }, radius: 12 };
    const bounds = routeBounds(path, [], 1, route.pan, route.radius);
    expect(placeConnectorToolbar({ x: 0, y: 0 }, bounds, { width: 100, height: 20 }, toolbar, route).collision).toBe(
      true
    );
    expect(placeConnectorToolbar({ x: 0, y: 0 }, bounds, viewport, toolbar, route).collision).toBe(false);
  });

  it("handles long paths without overflowing the argument stack", () => {
    const path = `M 0 0 ${Array.from({ length: 100000 }, (_, i) => `L ${i} 0`).join(" ")}`;
    expect(routeBounds(path, [], 1, { x: 0, y: 0 }, 1).right).toBe(100000);
  });

  it("includes cubic control points and waypoints in conservative route bounds", () => {
    expect(routeBounds("M 0 0 C 10 -80, 90 120, 100 0", [{ x: -30, y: 20 }], 1, { x: 0, y: 0 }, 10)).toEqual({
      left: -40,
      right: 110,
      top: -90,
      bottom: 130,
    });
  });
});
