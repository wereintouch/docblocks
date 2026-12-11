import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { buildSyncStep1Frame, buildSyncUpdateFrame, extractUpdatePayload } from "../src/sync/ws-frames";
import { WsSyncProvider } from "../src/sync/ws-provider";
import type { WsLike } from "../src/sync/ws-provider";

const URL = "ws://localhost/doc-1";

function replayHarness() {
  const sent: Uint8Array[] = [];
  const socket: WsLike = {
    send: (bytes) => sent.push(bytes),
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  const provider = new WsSyncProvider(URL, { webSocketImpl: () => socket });
  const connect = async () => {
    const attempt = provider.connect();
    socket.onopen?.(undefined);
    await attempt;
  };
  const receive = (update: Uint8Array) => socket.onmessage?.({ data: buildSyncUpdateFrame(update) });
  const requestCatchup = (peer: Y.Doc) => socket.onmessage?.({ data: buildSyncStep1Frame(peer) });
  return { provider, sent, connect, receive, requestCatchup };
}

function applyReplay(provider: WsSyncProvider, doc: Y.Doc): void {
  const updates: Uint8Array[] = [];
  const unsubscribe = provider.onUpdate((bytes) => updates.push(bytes));
  unsubscribe();
  expect(updates).toHaveLength(1);
  Y.applyUpdate(doc, updates[0]!);
}

describe("late wire-state replay", () => {
  it("replays received text but keeps an unacknowledged offline edit in outgoing sync", async () => {
    const { provider, sent, connect, receive, requestCatchup } = replayHarness();
    const remote = new Y.Doc();
    const local = new Y.Doc();
    const replay = new Y.Doc();
    const flushed = new Y.Doc();
    const peer = new Y.Doc();
    try {
      await connect();
      const remoteText = remote.getText("remote");
      remoteText.insert(0, "R");
      receive(Y.encodeStateAsUpdate(remote));
      const remoteBase = Y.encodeStateVector(remote);
      remoteText.insert(1, "-increment");
      receive(Y.encodeStateAsUpdate(remote, remoteBase));

      provider.disconnect();
      local.getText("local").insert(0, "L");
      provider.sendUpdate(Y.encodeStateAsUpdate(local));

      applyReplay(provider, replay);
      expect(replay.getText("remote").toString()).toBe("R-increment");
      expect(replay.getText("local").toString()).toBe("");

      const sentBeforeReconnect = sent.length;
      await connect();
      expect(provider.getPendingStats().pendingBytes).toBe(0);
      const flush = extractUpdatePayload(sent.at(-1)!);
      expect(flush).not.toBeNull();
      Y.applyUpdate(flushed, flush!);
      expect(flushed.getText("remote").toString()).toBe("R-increment");
      expect(flushed.getText("local").toString()).toBe("L");
      expect(sent[sentBeforeReconnect]).toEqual(buildSyncStep1Frame(flushed));
      expect(Y.decodeStateVector(provider.getLocalStateVector())).toEqual(
        Y.decodeStateVector(Y.encodeStateVector(flushed))
      );

      const sentBeforeCatchup = sent.length;
      requestCatchup(peer);
      expect(sent).toHaveLength(sentBeforeCatchup + 1);
      const catchup = extractUpdatePayload(sent.at(-1)!);
      expect(catchup).not.toBeNull();
      Y.applyUpdate(peer, catchup!);
      expect(peer.getText("remote").toString()).toBe("R-increment");
      expect(peer.getText("local").toString()).toBe("L");
    } finally {
      provider.destroy();
      for (const doc of [remote, local, replay, flushed, peer]) doc.destroy();
    }
  });

  it("replays incremental bytes that depend on local state the subscriber already has", async () => {
    const { provider, connect, receive } = replayHarness();
    const local = new Y.Doc();
    const remote = new Y.Doc();
    const replay = new Y.Doc();
    try {
      await connect();
      local.getText("text").insert(0, "L");
      const localUpdate = Y.encodeStateAsUpdate(local);
      provider.sendUpdate(localUpdate);
      Y.applyUpdate(remote, localUpdate);
      remote.getText("text").insert(1, "R");
      receive(Y.encodeStateAsUpdate(remote, Y.encodeStateVector(local)));

      applyReplay(provider, replay);
      expect(replay.getText("text").toString()).toBe("");
      Y.applyUpdate(replay, localUpdate);
      expect(replay.getText("text").toString()).toBe("LR");
    } finally {
      provider.destroy();
      for (const doc of [local, remote, replay]) doc.destroy();
    }
  });

  it("does not replay a live update rejected by an earlier listener", async () => {
    const { provider, connect, receive } = replayHarness();
    const remote = new Y.Doc();
    const replay = new Y.Doc();
    try {
      await connect();
      const text = remote.getText("remote");
      text.insert(0, "accepted");
      receive(Y.encodeStateAsUpdate(remote));
      let reject = false;
      const unsubscribe = provider.onUpdate(() => {
        if (reject) throw new Error("app rejected update");
      });
      reject = true;
      const base = Y.encodeStateVector(remote);
      text.insert(text.length, "-rejected");
      expect(() => receive(Y.encodeStateAsUpdate(remote, base))).toThrow("app rejected update");
      unsubscribe();

      applyReplay(provider, replay);
      expect(replay.getText("remote").toString()).toBe("accepted");
    } finally {
      provider.destroy();
      remote.destroy();
      replay.destroy();
    }
  });
});
