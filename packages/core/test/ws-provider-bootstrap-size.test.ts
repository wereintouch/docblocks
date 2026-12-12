import { describe, expect, it, vi } from "vitest";
import { messageYjsSyncStep2 } from "y-protocols/sync";

import { type Doc, createDoc, openDoc } from "../src/core";
import { WsSyncProvider, attach } from "../src/sync";
import { buildSyncUpdateFrame } from "../src/sync/ws-frames";
import { WsRelay } from "./ws-relay";

const URL = "ws://relay/bootstrap";
const DOC_ID = "shared";

function seededDoc(length: number) {
  const doc = createDoc({ id: DOC_ID, createdAt: "2026-01-01T00:00:00Z" });
  const block = doc.insertBlock("paragraph");
  doc.insertText(block, 0, "x".repeat(length));
  return { doc, block };
}

async function seedRoom(relay: WsRelay, doc: Doc) {
  const writer = new WsSyncProvider(URL, { webSocketImpl: (url) => relay.connect(url) });
  try {
    writer.sendUpdate(doc.encode());
    await writer.connect();
    await relay.deliver();
  } finally {
    writer.destroy();
  }
}

describe("WebSocket receive limits", () => {
  it("loads a room larger than 4 MiB into an opened document with default options", async () => {
    const relay = new WsRelay();
    const opts = { webSocketImpl: (url: string) => relay.connect(url) };
    const { doc, block } = seededDoc(5 * 1024 * 1024);
    const opened = openDoc({ id: DOC_ID });
    const onInitialSync = vi.fn(() => expect(opened.getChildren(DOC_ID)).toEqual([block]));
    const reader = new WsSyncProvider(URL, { ...opts, onInitialSync });
    const session = attach(opened, reader);
    try {
      await seedRoom(relay, doc);
      await reader.connect();
      expect(onInitialSync).not.toHaveBeenCalled();
      relay.setDuplicateAll(true);
      await relay.deliver();
      expect(onInitialSync).toHaveBeenCalledTimes(1);
      reader.disconnect();
      await reader.connect();
      await relay.deliver();
      expect(onInitialSync).toHaveBeenCalledTimes(2);
      expect(opened.getChildren(DOC_ID)).toEqual([block]);
      expect(opened.getText(block) === doc.getText(block)).toBe(true);
    } finally {
      session.detach();
      reader.destroy();
    }
  });

  it.each([0, 1])("enforces a ceiling %i bytes below the message size", async (excess) => {
    const relay = new WsRelay();
    const { doc, block } = seededDoc(512);
    // Step2 and sync-update use the same length prefix and update payload.
    const frame = buildSyncUpdateFrame(doc.encode());
    frame[1] = messageYjsSyncStep2;
    const frameBytes = frame.byteLength;
    const maxFrameBytes = frameBytes - excess;
    const onFrameTooLarge = vi.fn(() => expect(relay.sockets.at(-1)?.closed).toBe(true));
    const onInitialSync = vi.fn();
    const reader = new WsSyncProvider(URL, {
      maxFrameBytes,
      onFrameTooLarge,
      onInitialSync,
      webSocketImpl: (url) => relay.connect(url),
    });
    const opened = openDoc({ id: DOC_ID });
    const session = attach(opened, reader);
    try {
      await reader.connect();
      const socket = relay.sockets.at(-1)!;
      socket.onmessage?.({ data: frame });
      if (excess === 0) {
        expect(opened.getChildren(DOC_ID)).toEqual([block]);
        expect(socket.closed).toBe(false);
        expect(onInitialSync).toHaveBeenCalledOnce();
        expect(onFrameTooLarge).not.toHaveBeenCalled();
      } else {
        expect(onInitialSync).not.toHaveBeenCalled();
        expect(onFrameTooLarge).toHaveBeenCalledExactlyOnceWith({ frameBytes, maxFrameBytes });
        expect(opened.getChildren(DOC_ID)).toEqual([]);
        await reader.connect();
        expect(relay.sockets.at(-1)).not.toBe(socket);
      }
    } finally {
      session.detach();
      reader.destroy();
    }
  });
});
