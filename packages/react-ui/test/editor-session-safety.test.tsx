// @vitest-environment jsdom
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createRef } from "react";

import { createDoc } from "docblocks-core";

import { centerBackgroundStyle, tileBackgroundStyle } from "../src/attributes/cover";
import { LinkPopover } from "../src/editing/link";
import { EditorProvider } from "../src/editor-provider";
import { usePresencePublish } from "../src/editor-provider/use-presence-publish";
import { createEditorStore } from "../src/state/store";
import { makePublishingProvider } from "./presence-sharing.helpers";

afterEach(() => vi.useRealTimers());

it("replaces cached anonymous awareness synchronously when presence is configured", async () => {
  vi.useFakeTimers();
  const doc = createDoc({ id: "presence-transition" });
  const blockId = doc.insertBlock("paragraph");
  const store = createEditorStore(doc);
  const { provider, published } = makePublishingProvider();
  const { rerender } = renderHook(
    ({ configured }) => usePresencePublish(provider, store, configured ? { userId: "user" } : undefined, false),
    { initialProps: { configured: false } }
  );
  act(() => store.getState().setSelection({ kind: "text", from: { blockId, offset: 0 }, to: null }));
  await act(async () => vi.advanceTimersByTime(50));
  expect(published.at(-1)?.selection).toEqual({ blockId, offset: 0 });
  const changes = vi.fn();
  doc.onChange(changes);
  act(() => store.getState().setSelection({ kind: "text", from: { blockId, offset: 1 }, to: null }));
  rerender({ configured: true });
  expect(published.at(-1)).toMatchObject({ userId: "user", selection: null });
  await act(async () => vi.advanceTimersByTime(50));
  expect(published.at(-1)).toMatchObject({ userId: "user", selection: null });
  expect(changes).not.toHaveBeenCalled();
});

it.each(["identity", "cipher"])(
  "replaces stale awareness and drops pending encryption when %s changes",
  async (change) => {
    vi.useFakeTimers();
    const doc = createDoc({ id: `presence-${change}` });
    const blockId = doc.insertBlock("paragraph");
    const store = createEditorStore(doc);
    const { provider, published } = makePublishingProvider();
    let release!: (value: string[]) => void;
    const oldCrypto = {
      encrypt: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<string[]>((resolve) => {
              release = resolve;
            })
        )
        .mockResolvedValue(["old cipher"]),
      decrypt: async () => null,
    };
    const newCrypto = { encrypt: vi.fn(async () => ["new cipher"]), decrypt: async () => null };
    const { rerender } = renderHook(
      ({ userId, crypto }) => usePresencePublish(provider, store, { userId, name: "Name", crypto }, false),
      { initialProps: { userId: "old", crypto: oldCrypto } }
    );
    const changes = vi.fn();
    doc.onChange(changes);
    act(() => {
      store.getState().setSelection({ kind: "text", from: { blockId, offset: 0 }, to: null });
      store.getState().setSharing("everyone");
    });
    await act(async () => vi.advanceTimersByTime(50));
    expect(published.at(-1)?.selection).toEqual({ blockId, offset: 0 });
    act(() => store.getState().setSharing(["recipient"]));
    const count = published.length;
    rerender({ userId: "old", crypto: oldCrypto });
    expect(published).toHaveLength(count);
    const next = { userId: change === "identity" ? "new" : "old", crypto: change === "cipher" ? newCrypto : oldCrypto };
    rerender(next);
    expect(published.at(-1)).toMatchObject({ userId: next.userId, selection: null });
    expect(published.at(-1)).not.toHaveProperty("selections");
    await act(async () => {});
    expect(published.at(-1)).toMatchObject({
      userId: next.userId,
      selections: [change === "cipher" ? "new cipher" : "old cipher"],
    });
    const last = published.at(-1);
    await act(async () => release(["old cipher"]));
    expect(published.at(-1)).toBe(last);
    const sequences = published.map((entry) => entry.seq as number);
    expect(sequences.every((seq, index) => index === 0 || seq > sequences[index - 1]!)).toBe(true);
    expect(changes).not.toHaveBeenCalled();
  }
);

it("does not write through an open link popover after changing to view", () => {
  const doc = createDoc({ id: "link-transition" });
  const blockId = doc.insertBlock("paragraph");
  doc.insertText(blockId, 0, "hello");
  doc.setMark(blockId, 0, 5, { type: "link", href: "https://example.test" });
  const state = {
    anchor: { x: 0, y: 0 },
    target: { kind: "single" as const, blockId, from: 0, to: 5 },
    prefilledHref: "https://example.test",
  };
  const rootRef = createRef<HTMLDivElement>();
  const scene = (mode: "edit" | "view") => (
    <EditorProvider doc={doc} mode={mode}>
      <LinkPopover rootRef={rootRef} state={state} onClose={() => {}} />
    </EditorProvider>
  );
  const { rerender, getByRole, getByPlaceholderText } = render(scene("edit"));
  const remove = getByRole("button", { name: "Remove link" });
  const input = getByPlaceholderText("Paste or type a link address");
  fireEvent.change(input, { target: { value: "https://new.example.test" } });
  const before = doc.toJSON();
  const changes = vi.fn();
  doc.onChange(changes);
  rerender(scene("view"));
  fireEvent.keyDown(input, { key: "Enter" });
  act(() => remove.click());
  expect(doc.toJSON()).toEqual(before);
  expect(changes).not.toHaveBeenCalled();
});

it("escapes a cover URL as a single CSS string in both modes", () => {
  const url = 'https://example.test/a"b\\c.png';
  for (const style of [tileBackgroundStyle(url), centerBackgroundStyle({ width: 100, height: 100 }, 100, url)]) {
    expect(style.backgroundImage).toBe('url("https://example.test/a\\22 b\\5c c.png")');
  }
});
