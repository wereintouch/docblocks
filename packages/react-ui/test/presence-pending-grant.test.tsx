// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { attach, createDoc, loadDoc } from "docblocks-core";

import { Editor, EditorProvider, usePresenceSharing, useSelection } from "../src";
import type { PresenceCrypto } from "../src";
import { caretAtFlat, fireSelectionChange } from "./keyboard.helpers";
import { CREATED_AT, makePublishingProvider } from "./presence-sharing.helpers";

const PUBLISH_WINDOW_MS = 50;

async function flushPublish() {
  await act(async () => vi.advanceTimersByTime(PUBLISH_WINDOW_MS));
}

afterEach(() => vi.useRealTimers());

it.each([
  { transition: "revoke", action: "revoking the grant" },
  { transition: "view", action: "entering view mode" },
] as const)(
  "clears shared selection and drops pending encryption without document changes when $action",
  async ({ transition }) => {
    vi.useFakeTimers();
    const doc = createDoc({ id: "selection-sharing", createdAt: CREATED_AT });
    const blockId = doc.insertBlock("paragraph");
    doc.insertText(blockId, 0, "hello");
    const { provider, published } = makePublishingProvider();
    const sendUpdate = vi.fn();
    provider.sendUpdate = sendUpdate;
    const transport = attach(doc, provider);
    const onChange = vi.fn();
    const onRemoteChange = vi.fn();
    const unsubscribe = doc.onChange(onChange);
    const unsubscribeRemote = doc.onRemoteChange(onRemoteChange);

    const completeEncryption: ((entries: string[]) => void)[] = [];
    const crypto: PresenceCrypto = {
      encrypt: () => new Promise((resolve) => completeEncryption.push(resolve)),
      decrypt: async () => null,
    };
    const presence = { userId: "local-user", crypto };
    let setSharing!: ReturnType<typeof usePresenceSharing>["setSharing"];
    function SelectionProbe() {
      const { sharing, setSharing: set } = usePresenceSharing();
      const selection = useSelection();
      setSharing = set;
      return (
        <output data-testid="selection-state" data-grant={JSON.stringify(sharing)}>
          {selection.kind === "text" ? selection.from.offset : "none"}
        </output>
      );
    }
    const editor = (mode: "edit" | "view") => (
      <EditorProvider doc={doc} provider={provider} presence={presence} mode={mode}>
        <Editor />
        <SelectionProbe />
      </EditorProvider>
    );
    const placeCaret = (offset: number) => {
      caretAtFlat(blockId, offset);
      fireSelectionChange();
    };

    try {
      expect(sendUpdate).toHaveBeenCalledTimes(1); // The document bootstrap is not an edit.
      sendUpdate.mockClear();
      doc.insertText(blockId, 5, "!");
      expect(sendUpdate).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onRemoteChange).not.toHaveBeenCalled();
      sendUpdate.mockClear();
      onChange.mockClear();

      const peer = loadDoc(doc.encode());
      peer.insertText(blockId, 6, "!");
      doc.applyUpdate(peer.encode());
      expect(sendUpdate).not.toHaveBeenCalled();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onRemoteChange).toHaveBeenCalledTimes(1);
      expect(published).toHaveLength(0);
      onChange.mockClear();
      onRemoteChange.mockClear();

      const before = doc.toJSON();
      const { container, rerender, getByTestId } = render(editor("edit"));
      const selection = getByTestId("selection-state");
      placeCaret(2);
      await flushPublish();
      expect(published).toHaveLength(1);
      expect(published[0]).toMatchObject({ userId: "local-user", selection: null });
      expect(published[0]).not.toHaveProperty("selections");

      await act(async () => setSharing(["recipient"]));
      expect(completeEncryption).toHaveLength(1);
      await act(async () => completeEncryption[0]!(["initial ciphertext"]));
      const lastSharedFrame = published.at(-1);
      expect(lastSharedFrame).toMatchObject({ selection: null, selections: ["initial ciphertext"] });
      placeCaret(3);
      await flushPublish();
      expect(selection.textContent).toBe("3");
      expect(completeEncryption).toHaveLength(2);
      expect(published.at(-1)).toBe(lastSharedFrame);

      const beforeTransition = published.length;
      if (transition === "view") {
        rerender(editor("view"));
        expect(published.slice(beforeTransition)).toHaveLength(1);
        await act(async () => setSharing("off"));
        expect(container.querySelector('[data-mode="view"]')).not.toBeNull();
        expect(selection.getAttribute("data-grant")).toBe('["recipient"]');
      } else {
        await act(async () => setSharing("off"));
        expect(selection.getAttribute("data-grant")).toBe('"off"');
        expect(selection.textContent).toBe("3");
      }

      const clearFrames = published.slice(beforeTransition);
      expect(clearFrames).toHaveLength(1);
      expect(clearFrames[0]).toMatchObject({ userId: "local-user", selection: null });
      expect(clearFrames[0]).not.toHaveProperty("selections");
      expect(Number(clearFrames[0]?.seq)).toBeGreaterThan(Number(lastSharedFrame?.seq));
      await act(async () => completeEncryption[1]!(["superseded ciphertext"]));
      await flushPublish();
      expect(published.slice(beforeTransition)).toEqual(clearFrames);
      expect(completeEncryption).toHaveLength(2);

      if (transition === "view") {
        rerender(editor("edit"));
      } else {
        placeCaret(1);
        await flushPublish();
        expect(selection.textContent).toBe("1");
        expect(published.slice(beforeTransition)).toHaveLength(2);
        expect(published.at(-1)).toMatchObject({ userId: "local-user", selection: null });
        expect(published.at(-1)).not.toHaveProperty("selections");
        expect(completeEncryption).toHaveLength(2);
      }
      await act(async () => setSharing("everyone"));
      placeCaret(4);
      await flushPublish();
      expect(published.at(-1)).toMatchObject({ selection: { blockId, offset: 4 } });
      expect(published.at(-1)).not.toHaveProperty("selections");
      expect(selection.textContent).toBe("4");
      expect(sendUpdate).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
      expect(onRemoteChange).not.toHaveBeenCalled();
      expect(doc.toJSON()).toEqual(before);
    } finally {
      unsubscribe();
      unsubscribeRemote();
      transport.detach();
    }
  }
);
