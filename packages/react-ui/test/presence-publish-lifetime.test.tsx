// @vitest-environment jsdom
// The awareness publish's lifetime races: focus after the cleanup must not
// resurrect a publish (the focus listener stands removed), and an in-flight
// async publish (the cipher's encrypt) must drop on the unmount / provider
// swap — never landing over the stale provider.
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";
import type { SyncProvider } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { usePresenceSharing } from "../src/hooks";
import type { PresenceCrypto, PresenceSharingMode } from "../src/presence";
import { CREATED_AT, makePublishingProvider } from "./presence-sharing.helpers";

/** A cipher whose encrypt holds until the test releases each call (the gate). */
function gatedCipher() {
  const gates: (() => void)[] = [];
  const crypto: PresenceCrypto = {
    encrypt: () =>
      new Promise<string[]>((resolve) => {
        gates.push(() => resolve(["enc:u2:u1:gate"]));
      }),
    decrypt: async () => null,
  };
  return { crypto, gates };
}

/** The mounted editor with the grant driver + the caret placed into the block. */
function mountEditor(provider: SyncProvider, presence: { userId: string; crypto?: PresenceCrypto }) {
  const doc = createDoc({ id: "doc-life", createdAt: CREATED_AT });
  const blockId = doc.insertBlock("paragraph");
  doc.insertText(blockId, 0, "hello");

  let setSharingStand: ((mode: PresenceSharingMode) => void) | null = null;
  function GrantDriver() {
    setSharingStand = usePresenceSharing().setSharing;
    return null;
  }

  const utils = render(
    <EditorProvider doc={doc} provider={provider} presence={presence}>
      <Editor />
      <GrantDriver />
    </EditorProvider>
  );

  // The caret inside the block (the inner editable holds the text) → the
  // store's selection slice updates → the debounced publish queues.
  const el = document.querySelector<HTMLElement>(`[data-block-id="${blockId}"]:not([data-slot="docblocks/row"])`)!;
  const inner = el.querySelector<HTMLElement>('[data-slot="docblocks/block-content"]')!;
  const range = document.createRange();
  range.setStart(inner.firstChild!, 2);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });

  return { ...utils, doc, blockId, setSharing: () => setSharingStand! };
}

/** Flushes the debounce window and the pending microtasks. */
async function flushPublish() {
  await act(async () => {
    vi.advanceTimersByTime(50);
  });
}

afterEach(() => vi.useRealTimers());

describe("awareness publish lifetime (the cleanup's races)", () => {
  it("a window focus after the unmount does not resurrect the publish", async () => {
    vi.useFakeTimers();
    const doc = createDoc({ id: "doc-focus", createdAt: CREATED_AT });
    const blockId = doc.insertBlock("paragraph");
    doc.insertText(blockId, 0, "hello");
    const { provider, published } = makePublishingProvider();
    const { unmount } = mountEditor(provider, { userId: "u-alice" });

    await flushPublish();
    // The caret's debounced publish landed (the identity frame over the default grant).
    expect(published).toHaveLength(1);

    unmount();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    // The focus listener stands removed with the effect — no publish after
    // the cleanup (the stale-null re-publish must not resurrect it).
    expect(published).toHaveLength(1);
  });

  it("the unmount drops an in-flight targeted publish (the cipher's encrypt lands nowhere)", async () => {
    vi.useFakeTimers();
    const { provider, published } = makePublishingProvider();
    const { crypto, gates } = gatedCipher();
    const { unmount, setSharing } = mountEditor(provider, { userId: "u-alice", crypto });

    await flushPublish();
    expect(published).toHaveLength(1);
    // The targeted grant publishes immediately — the encrypt holds in flight.
    await act(async () => {
      setSharing()(["u2"]);
    });
    expect(gates).toHaveLength(1);
    expect(published).toHaveLength(1);

    unmount();
    await act(async () => {
      gates.forEach((release) => release());
    });
    // The awaited payload stands dropped over the unmount — the stale
    // provider never receives it.
    expect(published).toHaveLength(1);
  });

  it("the provider swap drops the in-flight publish (the old provider is never written)", async () => {
    vi.useFakeTimers();
    const old = makePublishingProvider();
    const next = makePublishingProvider();
    const { crypto, gates } = gatedCipher();
    const presence = { userId: "u-alice", crypto };
    const { doc, unmount, setSharing, rerender } = mountEditor(old.provider, presence);

    await flushPublish();
    expect(old.published).toHaveLength(1);
    await act(async () => {
      setSharing()(["u2"]);
    });
    expect(gates).toHaveLength(1);

    // The provider swap re-runs the effect over the new transport.
    rerender(
      <EditorProvider doc={doc} provider={next.provider} presence={presence}>
        <Editor />
      </EditorProvider>
    );
    await act(async () => {
      gates.forEach((release) => release());
    });
    // The in-flight publish was dropped by the swap's cleanup: neither the
    // old provider (stale write) nor the new one (the dropped publish) holds it.
    expect(old.published).toHaveLength(1);
    expect(next.published).toHaveLength(0);
    unmount();
  });

  it("a focus after the unmount during the in-flight publish spawns no new publication", async () => {
    vi.useFakeTimers();
    const { provider, published } = makePublishingProvider();
    const { crypto, gates } = gatedCipher();
    const { unmount, setSharing } = mountEditor(provider, { userId: "u-alice", crypto });

    await flushPublish();
    expect(published).toHaveLength(1);
    await act(async () => {
      setSharing()(["u2"]);
    });
    expect(gates).toHaveLength(1);

    unmount();
    // The focus over the cleaned-up editor must not queue a fresh publish
    // (a leaked focus listener would hold the cipher for a second encrypt).
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(gates).toHaveLength(1);

    await act(async () => {
      gates.forEach((release) => release());
    });
    // Only the pre-unmount publish stands; the dropped one never lands.
    expect(published).toHaveLength(1);
  });
});
