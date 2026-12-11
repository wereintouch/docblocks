// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";
import type { PresenceSelection, SyncProvider } from "docblocks-core";

import { EditorProvider } from "../src/editor-provider";
import { usePresence } from "../src/hooks";
import { CREATED_AT, caret, makePublishingProvider } from "./presence-sharing.helpers";

it("keeps the new provider's roster when decryption from the old provider finishes late", async () => {
  const old = makePublishingProvider();
  const next = makePublishingProvider();
  const doc = createDoc({ id: "presence-receive-lifetime", createdAt: CREATED_AT });
  const blockId = doc.insertBlock("paragraph");
  let finishDecrypt: (selection: PresenceSelection) => void = () => {};
  const decrypt = vi.fn(
    () =>
      new Promise<PresenceSelection>((resolve) => {
        finishDecrypt = resolve;
      })
  );
  const presence = { userId: "local", crypto: { encrypt: async () => [], decrypt } };

  function Roster() {
    const peers = usePresence();
    return <output>{peers.map((peer) => peer.peerId).join(", ")}</output>;
  }
  const tree = (provider: SyncProvider) => (
    <EditorProvider doc={doc} provider={provider} presence={presence} mode="view">
      <Roster />
    </EditorProvider>
  );
  const { rerender } = render(tree(old.provider));
  await act(async () => {
    old.emit([{ peerId: "old-peer", selection: null, selections: ["encrypted"], seq: 10, updatedAt: 1 }]);
  });
  expect(decrypt).toHaveBeenCalledWith("encrypted");

  rerender(tree(next.provider));
  await act(async () => {
    next.emit([{ peerId: "current-peer", selection: null, seq: 1, updatedAt: 2 }]);
  });
  expect(screen.getByRole("status").textContent).toBe("current-peer");

  await act(async () => finishDecrypt(caret(blockId, 0)));
  expect(screen.getByRole("status").textContent).toBe("current-peer");
});
