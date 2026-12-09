import { describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { subscribeRow } from "../src/state/row-subscriptions";
import { createEditorStore } from "../src/state/store";

function setup(count = 3) {
  const doc = createDoc({ id: "doc-1", createdAt: "2026-10-10T00:00:00.000Z" });
  const ids = Array.from({ length: count }, () => doc.insertBlock("paragraph"));
  const store = createEditorStore(doc);
  const disconnect = doc.onChange((change) => store.getState().applyChange(change));
  return { doc, ids, store, disconnect };
}

describe("row subscriptions", () => {
  it("routes typing to the changed block and ignores caret offset changes", () => {
    const { doc, ids, store, disconnect } = setup(80);
    const block = ids.map((id) => {
      const listener = vi.fn();
      const unsubscribe = subscribeRow(store, id, "block", listener);
      return { listener, unsubscribe };
    });
    const chrome = ids.map((id) => {
      const listener = vi.fn();
      const unsubscribe = subscribeRow(store, id, "chrome", listener);
      return { listener, unsubscribe };
    });
    const edited = ids[20]!;
    store.getState().setSelection({ kind: "text", from: { blockId: edited, offset: 0 }, to: null });
    chrome.forEach(({ listener }) => listener.mockClear());

    const before = store.getState();
    doc.insertText(edited, 0, "abc");
    const after = store.getState();
    expect(block[20]!.listener).toHaveBeenCalledOnce();
    expect(block[20]!.listener).toHaveBeenCalledWith(after, before);
    expect(block.filter(({ listener }) => listener.mock.calls.length > 0)).toHaveLength(1);
    expect(chrome.every(({ listener }) => listener.mock.calls.length === 0)).toBe(true);

    store.getState().setSelection({ kind: "text", from: { blockId: edited, offset: 2 }, to: null });
    expect(block[20]!.listener).toHaveBeenCalledOnce();
    expect(chrome.every(({ listener }) => listener.mock.calls.length === 0)).toBe(true);
    [...block, ...chrome].forEach(({ unsubscribe }) => unsubscribe());
    disconnect();
  });

  it("notifies only the old and new text heads and changed block-selection memberships", () => {
    const { ids, store, disconnect } = setup();
    const [a, b, c] = ids as [string, string, string];
    const listeners = ids.map(() => vi.fn());
    const stop = ids.map((id, index) => subscribeRow(store, id, "chrome", listeners[index]!));
    const counts = () => listeners.map((listener) => listener.mock.calls.length);

    store.getState().setSelection({ kind: "text", from: { blockId: a, offset: 0 }, to: null });
    expect(counts()).toEqual([1, 0, 0]);
    store.getState().setSelection({ kind: "text", from: { blockId: b, offset: 0 }, to: null });
    expect(counts()).toEqual([2, 1, 0]);
    store.getState().setSelection({ kind: "blocks", ids: [b, c], anchorId: b });
    expect(counts()).toEqual([2, 2, 1]);
    store.getState().setSelection({ kind: "blocks", ids: [c, a], anchorId: c });
    expect(counts()).toEqual([3, 3, 1]);
    store.getState().setSelection({ kind: "blocks", ids: [a, c], anchorId: a });
    expect(counts()).toEqual([3, 3, 1]);
    store.getState().setSelection({ kind: "none" });
    expect(counts()).toEqual([4, 3, 2]);
    stop.forEach((unsubscribe) => unsubscribe());
    disconnect();
  });

  it("routes collapse membership and upload reference changes to affected rows", () => {
    const { ids, store, disconnect } = setup();
    const [a, b] = ids as [string, string, string];
    const listeners = ids.map(() => vi.fn());
    const stop = ids.map((id, index) => subscribeRow(store, id, "chrome", listeners[index]!));
    const counts = () => listeners.map((listener) => listener.mock.calls.length);
    store.getState().setCollapsed(a, true);
    store.getState().setCollapsed(a, true);
    expect(counts()).toEqual([1, 0, 0]);
    store.getState().setCollapsed(a, false);
    expect(counts()).toEqual([2, 0, 0]);

    const upload = { blockId: a, phase: "picker" } as const;
    store.getState().setFileUpload(upload);
    store.getState().setFileUpload(upload);
    expect(counts()).toEqual([3, 0, 0]);
    store.getState().setFileUpload({ blockId: a, phase: "uploading" });
    expect(counts()).toEqual([4, 0, 0]);
    store.getState().setFileUpload({ blockId: b, phase: "picker" });
    expect(counts()).toEqual([5, 1, 0]);
    store.getState().setFileUpload(null);
    expect(counts()).toEqual([5, 2, 0]);
    stop.forEach((unsubscribe) => unsubscribe());
    disconnect();
  });

  it("handles combined raw patches and block removal with state pairs", () => {
    const { ids, store, disconnect } = setup();
    const [a, b, c] = ids as [string, string, string];
    const block = ids.map(() => vi.fn());
    const chrome = ids.map(() => vi.fn());
    const stop = ids.flatMap((id, index) => [
      subscribeRow(store, id, "block", block[index]!),
      subscribeRow(store, id, "chrome", chrome[index]!),
    ]);
    const before = store.getState();
    const changed = { ...before.blocks[a]! };
    store.setState({
      blocks: { ...before.blocks, [a]: changed },
      selection: { kind: "blocks", ids: [b], anchorId: b },
      collapsedIds: [c],
      fileUpload: { blockId: a, phase: "picker" },
    });
    const after = store.getState();
    expect(block.map((listener) => listener.mock.calls.length)).toEqual([1, 0, 0]);
    expect(chrome.map((listener) => listener.mock.calls.length)).toEqual([1, 1, 1]);
    expect(block[0]).toHaveBeenCalledWith(after, before);
    expect(chrome[0]).toHaveBeenCalledWith(after, before);
    expect(chrome[1]).toHaveBeenCalledWith(after, before);
    expect(chrome[2]).toHaveBeenCalledWith(after, before);

    const { [a]: removed, ...remaining } = after.blocks;
    expect(removed).toBe(changed);
    store.setState({ blocks: remaining });
    expect(block.map((listener) => listener.mock.calls.length)).toEqual([2, 0, 0]);
    expect(block[0]).toHaveBeenLastCalledWith(store.getState(), after);
    expect(chrome.map((listener) => listener.mock.calls.length)).toEqual([1, 1, 1]);
    stop.forEach((unsubscribe) => unsubscribe());
    disconnect();
  });

  it("delivers nested writes in commit order and skips listeners removed during delivery", () => {
    const { ids, store, disconnect } = setup();
    const [a, b] = ids as [string, string, string];
    const calls: string[] = [];
    const dropped = vi.fn();
    const stop = subscribeRow(store, a, "block", () => {
      stopDropped();
      store.getState().setSelection({ kind: "blocks", ids: [b], anchorId: b });
    });
    const stopDropped = subscribeRow(store, a, "block", dropped);
    const stopBlock = subscribeRow(store, a, "block", (next, prev) =>
      calls.push(`${prev.selection.kind}:${next.selection.kind}`)
    );
    const stopChrome = subscribeRow(store, b, "chrome", (next, prev) =>
      calls.push(`${prev.selection.kind}:${next.selection.kind}`)
    );
    store.setState((prev) => ({ blocks: { ...prev.blocks, [a]: { ...prev.blocks[a]! } } }));
    expect(calls).toEqual(["none:none", "none:blocks"]);
    expect(dropped).not.toHaveBeenCalled();
    stop();
    stopBlock();
    stopChrome();
    disconnect();
  });

  it("routes resync snapshots and stops notifying an unsubscribed listener", () => {
    const { doc, ids, store, disconnect } = setup();
    const [a, b] = ids as [string, string, string];
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = subscribeRow(store, a, "block", first);
    const stopSecond = subscribeRow(store, b, "block", second);
    store.getState().resync();
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();

    disconnect();
    doc.insertText(a, 0, "missed");
    const before = store.getState();
    store.getState().resync();
    expect(first).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledWith(store.getState(), before);
    expect(second).not.toHaveBeenCalled();
    stopFirst();
    doc.insertText(a, 6, "!");
    store.getState().resync();
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    stopSecond();
  });
});
