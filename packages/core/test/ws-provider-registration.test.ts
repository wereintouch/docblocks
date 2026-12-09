import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, loadDoc } from "../src/core";
import { attach } from "../src/sync";
import { WsSyncProvider } from "../src/sync/ws-provider";
import { WsRelay } from "./ws-relay";

/**
 * WsSyncProvider.onUpdate's registration rollback: a callback that throws
 * at the initial (synchronous) accumulated-state delivery is rolled back —
 * the original error stands, the rolled-back callback is not re-invoked on
 * the next event, and an earlier subscription keeps receiving.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";
const DOC_ID = "d1";
const URL = "ws://relay/doc-1";

describe("onUpdate registration", () => {
  it("a throwing initial delivery rolls the registration back without disturbing earlier subscribers", async () => {
    const relay = new WsRelay();
    const aProvider = new WsSyncProvider(URL, { webSocketImpl: (u) => relay.connect(u) });
    const aDoc = createDoc({ id: DOC_ID, createdAt: CREATED_AT });
    attach(aDoc, aProvider);
    await aProvider.connect();
    await relay.deliver();
    const p = aDoc.insertBlock("paragraph");
    aDoc.insertText(p, 0, "hello");
    await relay.deliver();

    // b: a raw provider (no attach) with an app-side doc the healthy
    // subscriber applies updates into. The subscription is registered
    // before the connect, so there is no synchronous delivery yet.
    const bProvider = new WsSyncProvider(URL, { webSocketImpl: (u) => relay.connect(u) });
    const docB = new Y.Doc();
    let healthyCalls = 0;
    let refuseReplay = false;
    const receive = (bytes: Uint8Array) => {
      if (refuseReplay) throw new Error("replay refused");
      healthyCalls += 1;
      Y.applyUpdate(docB, bytes);
    };
    bProvider.onUpdate(receive);
    await bProvider.connect();
    await relay.deliver();
    // The provider holds accumulated state from the wire now (the room's
    // "hello") — the next registration stands the synchronous delivery.
    expect(loadDoc(Y.encodeStateAsUpdate(docB)).getText(p)).toBe("hello");
    expect(healthyCalls).toBe(1); // the accumulated-state delivery

    // The failing registration: the initial delivery throws the app's own
    // error. The error stands (the same instance) and the registration is
    // rolled back.
    const boom = new Error("app failure");
    let failingCalls = 0;
    let thrown: unknown;
    try {
      bProvider.onUpdate(() => {
        failingCalls += 1;
        throw boom;
      });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBe(boom);
    expect(failingCalls).toBe(1); // the initial delivery attempt only

    refuseReplay = true;
    expect(() => bProvider.onUpdate(receive)).toThrow("replay refused");
    refuseReplay = false;

    // The next remote update: the rolled-back callback is not re-invoked,
    // the earlier subscriber receives it, and the app doc and the internal
    // vector converge to the source's state.
    aDoc.insertText(p, 5, "-world");
    await relay.deliver();
    expect(failingCalls).toBe(1); // not re-invoked on the next event
    expect(healthyCalls).toBe(2); // the earlier subscription is untouched
    expect(loadDoc(Y.encodeStateAsUpdate(docB)).getText(p)).toBe("hello-world");
    const bSV = Y.decodeStateVector(bProvider.getLocalStateVector());
    const aSV = Y.decodeStateVector(Y.encodeStateVector(aDoc.raw));
    expect(aSV.size).toBeGreaterThan(0);
    for (const [client, clock] of aSV) expect(bSV.get(client)).toBe(clock);
  });
});
