import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidOperationError, createDoc, openDoc } from "../src/core";

/**
 * `openDoc`: the id stand of an existing document over a completely
 * unwritten CRDT state. The state belongs to the server — the sync
 * session's bootstrap must stay empty, so any local write (the metadata seed
 * included) would land a phantom version of an unchanged document.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

const clientCount = (bytes: Uint8Array): number => Y.decodeStateVector(bytes).size;

describe("openDoc: the unwritten state", () => {
  it("holds no CRDT state at all (no local client, no elements)", () => {
    const doc = openDoc({ id: "d1" });

    // An untouched doc's state vector carries the empty client count.
    expect(Y.encodeStateVector(doc.raw).length).toBe(1);
    expect(clientCount(doc.encode())).toBe(0);
    // The CRDT surface is untouched: no meta, no blocks, no root order.
    expect(doc.raw.getMap("meta").size).toBe(0);
    expect(doc.raw.getMap("blocks").size).toBe(0);
    expect(doc.raw.getArray("rootOrder").length).toBe(0);
  });

  it("reports the opened id through the id stand, with the reads empty", () => {
    const doc = openDoc({ id: "d1" });

    expect(doc.meta.id).toBe("d1");
    expect(doc.meta).toEqual({ v: 1, id: "d1", title: "", createdAt: "" });
    expect(doc.getChildren("d1")).toEqual([]);
    expect(doc.getBlock("d1")).toBeNull();
    expect(doc.toJSON()).toEqual({ v: 1, id: "d1", title: "", createdAt: "", blocks: {} });
    expect(doc.lastUpdatedAt).toBeNull();
  });

  it("stands superseded by the CRDT id once a state lands", () => {
    const doc = openDoc({ id: "opened-id" });
    const server = createDoc({ id: "server-id", createdAt: CREATED_AT });

    doc.applyUpdate(server.encode());

    expect(doc.raw.getMap("meta").get("id")).toBe("server-id");
    expect(doc.meta.id).toBe("server-id");
    expect(doc.getChildren("server-id")).toEqual([]);
  });

  it("rejects a reserved id at the boundary", () => {
    expect(() => openDoc({ id: "__proto__" })).toThrow(InvalidOperationError);
  });

  it("rejects every local write until the state arrives, and stays unwritten", () => {
    const doc = openDoc({ id: "d1" });

    for (const write of [
      () => doc.setTitle("early title"),
      () => doc.setAvatar("A"),
      () => doc.setAttribute("key", "value"),
      () => doc.transact(() => {}),
      () => doc.insertBlock("paragraph"),
    ]) {
      expect(write).toThrow(InvalidOperationError);
    }
    expect(Y.encodeStateVector(doc.raw).length).toBe(1);
  });

  it("uses the injected block id generator for the writes after the state lands", () => {
    let n = 0;
    const doc = openDoc({ id: "d1", generateId: () => `b${n++}` });
    const server = createDoc({ id: "d1", createdAt: CREATED_AT });
    doc.applyUpdate(server.encode());

    expect(doc.insertBlock("paragraph")).toBe("b0");
  });
});
