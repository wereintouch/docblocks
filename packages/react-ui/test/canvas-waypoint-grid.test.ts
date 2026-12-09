import { describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { createWaypointSessions } from "../src/canvas/viewport/session-waypoint";
import { createViewportStore } from "../src/canvas/viewport/viewport-store";

describe("waypoint grid", () => {
  it("previews and commits the same snapped point and skips a snapped no-op", () => {
    const doc = createDoc({ id: "waypoint-grid" });
    const surface = doc.insertBlock("surface");
    const id = doc.insertBlock(
      "connector",
      { start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, points: [[20, 20]] },
      { parent: surface }
    );
    const store = createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
    const sessions = createWaypointSessions(store, doc);
    const update = vi.spyOn(doc, "updateBlock");
    sessions.beginConnectorWaypoint(id, 0, { x: 20, y: 20 }, 20, 20);
    sessions.moveConnectorWaypoint({ x: 34, y: 26 });
    expect(store.getState().connectorEndpointPreview?.point).toEqual({ x: 30, y: 30 });
    sessions.endConnectorWaypoint(34, 26);
    const block = doc.getBlock(id);
    expect(block?.type === "connector" && block.attrs.points).toEqual([[30, 30]]);
    expect(update).toHaveBeenCalledTimes(1);
    sessions.beginConnectorWaypoint(id, 0, { x: 30, y: 30 }, 20, 20);
    sessions.moveConnectorWaypoint({ x: 31, y: 31 });
    sessions.endConnectorWaypoint(31, 31);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("snaps an added waypoint", () => {
    const doc = createDoc({ id: "waypoint-add-grid" });
    const surface = doc.insertBlock("surface");
    const id = doc.insertBlock("connector", { start: { x: 0, y: 0 }, end: { x: 54, y: 26 } }, { parent: surface });
    createWaypointSessions(createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } }), doc).addConnectorWaypoint(id);
    const block = doc.getBlock(id);
    expect(block?.type === "connector" && block.attrs.points).toEqual([[30, 10]]);
  });
});
