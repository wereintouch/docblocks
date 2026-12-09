import { describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { createConnectorSessions } from "../src/canvas/viewport/session-connector";
import { createViewportStore } from "../src/canvas/viewport/viewport-store";

describe("endpoint grid", () => {
  it("previews and commits snapped free endpoints and skips no-op drags", () => {
    const doc = createDoc({ id: "endpoint-grid" });
    const surface = doc.insertBlock("surface");
    const id = doc.insertBlock("connector", { start: { x: 20, y: 20 }, end: { x: 100, y: 100 } }, { parent: surface });
    const store = createViewportStore({ zoom: 1, pan: { x: 0, y: 0 } });
    const sessions = createConnectorSessions(store, doc, { current: null });
    const update = vi.spyOn(doc, "updateBlock");
    sessions.beginConnectorEndpoint(id, "start", { x: 20, y: 20 }, 20, 20);
    sessions.moveConnectorEndpoint({ x: 34, y: 26 });
    expect(store.getState().connectorEndpointPreview?.point).toEqual({ x: 30, y: 30 });
    sessions.endConnectorEndpoint(34, 26);
    const block = doc.getBlock(id);
    expect(block?.type === "connector" && block.attrs.start).toEqual({ x: 30, y: 30 });
    expect(update).toHaveBeenCalledTimes(1);
    sessions.beginConnectorEndpoint(id, "start", { x: 30, y: 30 }, 20, 20);
    sessions.moveConnectorEndpoint({ x: 31, y: 31 });
    sessions.endConnectorEndpoint(31, 31);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
