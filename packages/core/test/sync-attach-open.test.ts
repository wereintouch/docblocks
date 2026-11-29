import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidOperationError, createDoc, loadDoc, openDoc } from "../src/core";
import { attach } from "../src/sync";
import { CREATED_AT, FakeProvider, baseState, loadPeer, makeIds } from "./sync-attach.helpers";

/**
 * `attach` over an opened doc (`openDoc`): the doc holds no state, so the
 * session's bootstrap sends nothing and the existing document gains no
 * phantom version on the server.
 */

const clientsOf = (bytes: Uint8Array): number[] => [...Y.decodeStateVector(bytes).keys()].sort((a, b) => a - b);

describe("attach: the opened doc's bootstrap", () => {
  it("sends nothing and converges to the provider's room state", () => {
    const provider = new FakeProvider();
    provider.internalState(); // the provider stands the accumulated-state contract
    const room = loadPeer(baseState());
    room.insertText("b0", 0, "remote text");
    provider.receiveFromWire(room.encode());

    const doc = openDoc({ id: "d1" });
    attach(doc, provider);

    // Nothing rode the wire: an unchanged document gains no update row.
    expect(provider.sent).toEqual([]);
    expect(doc.toJSON()).toEqual(room.toJSON());
    // The joiner introduced no client into the server-side state.
    expect(clientsOf(Y.encodeStateAsUpdate(provider.internalState()))).toEqual(
      clientsOf(Y.encodeStateAsUpdate(room.raw))
    );
  });

  it("stands no writes before the first sync: the state is the server's", () => {
    const provider = new FakeProvider();
    provider.internalState();
    const room = loadPeer(baseState());
    room.insertText("b0", 0, "remote text");
    provider.receiveFromWire(room.encode());

    // The layout and the metadata are the arrived state: a write before it
    // is rejected — never a partial layout or a lone meta write pushed into
    // the room (the phantom version).
    const doc = openDoc({ id: "d1", generateId: makeIds("local") });
    expect(() => doc.insertBlock("paragraph")).toThrow(InvalidOperationError);
    expect(() => doc.setTitle("renamed early")).toThrow(InvalidOperationError);
    expect(() => doc.transact(() => {})).toThrow(InvalidOperationError);
    expect(Y.encodeStateVector(doc.raw).length).toBe(1); // still unwritten

    // The guard stands over the doc's state, not the session: attached but
    // not yet answered is still the unwritten doc.
    const pending = new FakeProvider();
    const pendingSession = attach(doc, pending);
    expect(() => doc.setTitle("renamed while connecting")).toThrow(InvalidOperationError);
    expect(pending.sent).toEqual([]);
    pendingSession.detach();

    // Once the state arrives, the same writes stand.
    attach(doc, provider);
    const typed = doc.insertBlock("paragraph");
    doc.insertText(typed, 0, "typed after sync");
    expect(provider.sent).toHaveLength(2); // one wire update per command; no bootstrap
    expect(loadDoc(Y.encodeStateAsUpdate(provider.internalState())).toJSON()).toEqual(doc.toJSON());
  });

  it("the seeded path still bootstraps its pre-attach layout", () => {
    const provider = new FakeProvider();
    provider.internalState();
    const doc = createDoc({ id: "d1", createdAt: CREATED_AT, generateId: makeIds("b") });
    doc.insertBlock("paragraph");

    attach(doc, provider);

    expect(provider.sent).toHaveLength(1);
    expect(provider.internalState().getMap("blocks").size).toBe(doc.raw.getMap("blocks").size);
  });

  it("emits the arrived root's children to the change subscribers of an empty doc", () => {
    const provider = new FakeProvider();
    const room = loadPeer(baseState());
    room.insertText("b0", 0, "remote text");

    const doc = openDoc({ id: "d1" });
    const changes: string[][] = [];
    doc.onChange((change) => changes.push(change.blockIds));
    attach(doc, provider);

    provider.deliver(room.encode());

    expect(changes.length).toBeGreaterThan(0);
    // The root order's arrival stands the root id as the changed block.
    expect(changes.some((ids) => ids.includes("d1"))).toBe(true);
    expect(doc.getChildren("d1")).toEqual(["b0"]);
    expect(doc.getText("b0")).toBe("remote text");
  });
});
