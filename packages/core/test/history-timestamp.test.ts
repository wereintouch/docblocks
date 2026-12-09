import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc } from "../src/core";
import { attach } from "../src/sync";
import { FakeProvider, baseState, deltaOf, loadPeer } from "./sync-attach.helpers";

/**
 * The `meta.updatedAt` stand of the undo/redo: every performed inverse stands
 * a fresh stamp of its own in its single wire update (the inverse's own time,
 * never the restored pre-edit value); an empty inverse stands no write.
 */
const T0 = "2026-01-01T09:59:00.000Z";
const T1 = "2026-01-01T10:00:00.000Z";
const T2 = "2026-01-01T10:01:00.000Z";
const T3 = "2026-01-01T10:02:00.000Z";
const T4 = "2026-01-01T10:05:00.000Z";
const T5 = "2026-01-01T11:00:00.000Z";

const setNow = (t: string): void => {
  vi.setSystemTime(new Date(t));
};

/** Count the doc's outgoing (content) updates over the call. */
const updatesOf = (doc: Doc, fn: () => void): number => {
  let updates = 0;
  const handler = () => updates++;
  doc.raw.on("update", handler);
  try {
    fn();
  } finally {
    doc.raw.off("update", handler); // Yjs on() returns the handler — off() unsubscribes
  }
  return updates;
};

describe("the updatedAt stand of the undo/redo", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setNow(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * A failing batch on a fresh peer (base stood at T0, the batch fails at T1)
   * with no step left; the caller checks the stand (it differs per scenario).
   */
  const failBatch = (fn: (d: Doc) => void): Doc => {
    setNow(T0); // the base stand is the pre-batch value
    const d = loadPeer(baseState());
    setNow(T1);
    expect(() => d.transact(() => fn(d))).toThrow();
    expect(d.canUndo).toBe(false);
    expect(d.canRedo).toBe(false);
    return d;
  };

  it("two edits, undo and redo: the stamp stands the step's own time on both replicas", () => {
    const base = baseState();
    const a = loadPeer(base);
    const b = loadPeer(base);

    setNow(T1);
    a.insertText("b0", 0, "hello");
    setNow(T2);
    a.insertText("b0", 5, " world");
    expect(a.lastUpdatedAt).toBe(T2);

    // The stamps ride the wire updates to the peer.
    b.applyUpdate(deltaOf(a, b));
    expect(b.getText("b0")).toBe("hello world");
    expect(b.lastUpdatedAt).toBe(T2);

    // The undo reverts the text and stands the UNDO's own time in one update.
    setNow(T3);
    expect(updatesOf(a, () => a.undo())).toBe(1);
    expect(a.getText("b0")).toBe("hello");
    expect(a.lastUpdatedAt).toBe(T3);
    expect(a.canUndo).toBe(true);
    expect(a.canRedo).toBe(true);

    b.applyUpdate(deltaOf(a, b));
    expect(b.lastUpdatedAt).toBe(T3);
    expect(a.toJSON()).toEqual(b.toJSON());

    // The redo across a clock change stands the REDO's own time.
    setNow(T4);
    expect(updatesOf(a, () => a.redo())).toBe(1);
    expect(a.getText("b0")).toBe("hello world");
    expect(a.lastUpdatedAt).toBe(T4);
    b.applyUpdate(deltaOf(a, b));
    expect(b.lastUpdatedAt).toBe(T4);
    expect(a.toJSON()).toEqual(b.toJSON());

    // The peer holds no local steps: its undo/redo stand no write at all.
    setNow(T5);
    expect(updatesOf(b, () => b.undo())).toBe(0);
    expect(updatesOf(b, () => b.redo())).toBe(0);
    expect(b.lastUpdatedAt).toBe(T4);
  });

  it("the stamped undo/redo ride the attach routing (one frame per step, the stamp converges)", () => {
    const base = baseState();
    const a = loadPeer(base);
    const provider = new FakeProvider();
    attach(a, provider);
    expect(provider.sent).toHaveLength(1); // the attach bootstrap

    setNow(T1);
    a.insertText("b0", 0, "x");
    expect(provider.sent).toHaveLength(2);

    setNow(T2);
    a.undo();
    expect(provider.sent).toHaveLength(3); // the inverse + the stamp: one outgoing update

    setNow(T3);
    a.redo();
    expect(provider.sent).toHaveLength(4);

    // A fresh peer over the wire frames converges on the text and the stamp.
    const peer = loadPeer(base);
    for (const frame of provider.sent) peer.applyUpdate(frame);
    expect(peer.getText("b0")).toBe("x");
    expect(peer.lastUpdatedAt).toBe(T3);
  });

  it("a meta-only inverse (the title edit) stands the stamp too", () => {
    const doc = loadPeer(baseState());

    setNow(T1);
    doc.setTitle("My title");
    expect(doc.lastUpdatedAt).toBe(T1);

    setNow(T2);
    expect(updatesOf(doc, () => doc.undo())).toBe(1);
    expect(doc.meta.title).toBe("");
    expect(doc.lastUpdatedAt).toBe(T2);
    expect(doc.canRedo).toBe(true);

    setNow(T3);
    expect(updatesOf(doc, () => doc.redo())).toBe(1);
    expect(doc.meta.title).toBe("My title");
    expect(doc.lastUpdatedAt).toBe(T3);
    expect(doc.canUndo).toBe(true);
  });

  it("multi-step undo/redo across distinct clocks: every inverse stands its own time", () => {
    const doc = loadPeer(baseState());

    setNow(T1);
    doc.insertText("b0", 0, "a");
    setNow(T2);
    doc.insertText("b0", 1, "b");
    expect(doc.getText("b0")).toBe("ab");

    const phases: Array<[string, () => void, string]> = [
      [T3, () => doc.undo(), "a"],
      [T4, () => doc.undo(), ""],
      [T5, () => doc.redo(), "a"],
      ["2026-01-01T12:00:00.000Z", () => doc.redo(), "ab"],
    ];
    for (const [t, inverse, text] of phases) {
      setNow(t);
      expect(updatesOf(doc, inverse)).toBe(1);
      expect(doc.getText("b0")).toBe(text);
      expect(doc.lastUpdatedAt).toBe(t);
    }
    expect(doc.canUndo).toBe(true);
    expect(doc.canRedo).toBe(false);
  });

  it("the stamp-only step (the explicit empty batch): the public inverse stands its own time, no cascade", () => {
    const doc = loadPeer(baseState());

    // An explicit empty transaction stands one stamp-only step (the metadata
    // write stand); the public undo and redo of it stand their own times.
    setNow(T1);
    doc.transact(() => {});
    expect(doc.lastUpdatedAt).toBe(T1);
    setNow(T2);
    expect(updatesOf(doc, () => doc.undo())).toBe(1);
    expect(doc.lastUpdatedAt).toBe(T2);
    setNow(T3);
    expect(updatesOf(doc, () => doc.redo())).toBe(1);
    expect(doc.lastUpdatedAt).toBe(T3);
    expect(doc.canUndo).toBe(true);

    // The stamp-only pair left the stack intact: a later edit undoes by
    // itself (the stamp-only steps do not cascade into it).
    setNow(T4);
    doc.insertText("b0", 0, "x");
    setNow(T5);
    doc.undo();
    expect(doc.getText("b0")).toBe("");
    expect(doc.lastUpdatedAt).toBe(T5);
    expect(doc.canRedo).toBe(true);
  });

  it("a stale step the peer already converged past stands no timestamp, no ghost step", () => {
    const base = baseState();
    const a = loadPeer(base);
    const b = loadPeer(base);

    setNow(T1);
    a.insertText("b0", 0, "a");
    setNow(T2);
    a.insertText("b0", 1, "b");

    // The peer deletes the whole text: A's steps become stale (their data
    // converges away over the wire — the peer's write deletes A's stamps).
    b.applyUpdate(deltaOf(a, b));
    setNow(T3);
    b.deleteText("b0", 0, 2);
    a.applyUpdate(deltaOf(b, a));
    expect(a.lastUpdatedAt).toBe(T3); // the peer's stand converges

    // The undo pops the stale steps: the inverse performs no change — no
    // stamp, no wire update, no ghost step (the stack is simply empty).
    setNow(T4);
    expect(updatesOf(a, () => a.undo())).toBe(0);
    expect(a.lastUpdatedAt).toBe(T3);
    expect(a.getText("b0")).toBe("");
    expect(a.canUndo).toBe(false);
    expect(a.canRedo).toBe(false);
    expect(a.toJSON()).toEqual(b.toJSON());
  });

  it("a failed batch rolls back with its own stand (never a stale pre-batch time)", () => {
    // A failed data batch: the data rolls back and the time stands the rollback's own (local write) time, not the pre-batch value.
    const doc = failBatch((d) => {
      d.insertText("b0", 0, "abc");
      throw new Error("boom");
    });
    expect(doc.getText("b0")).toBe("");
    expect(doc.lastUpdatedAt).toBe(T1);

    // A failed EMPTY batch (no data write): its stamp-only step rolls back the old way — the pre-batch stand comes back.
    const emptyDoc = failBatch(() => {
      throw new Error("early");
    });
    expect(emptyDoc.lastUpdatedAt).toBe(T0);

    // A nested failed batch joins the outer one (one transaction, one step): the data rolls back at the rollback's own time.
    const nested = failBatch((d) => {
      d.transact(() => {
        d.insertText("b0", 0, "x");
        throw new Error("inner");
      });
    });
    expect(nested.getText("b0")).toBe("");
    expect(nested.lastUpdatedAt).toBe(T1);

    // The nested EMPTY variant's stamp-only tag survives the nesting: the pre-batch stand comes back.
    const nestedEmpty = failBatch((d) =>
      d.transact(() => {
        throw new Error("early");
      })
    );
    expect(nestedEmpty.lastUpdatedAt).toBe(T0);
  });

  it("a failed block-removal batch rolls back with the removed text intact", () => {
    const base = baseState();
    const doc = loadPeer(base);
    const frames: Uint8Array[] = [];
    doc.raw.on("update", (u) => frames.push(u));

    const b1 = doc.insertBlock("paragraph");
    doc.insertText(b1, 0, "keep");

    setNow(T1);
    expect(() =>
      doc.transact(() => {
        doc.removeBlock(b1);
        doc.insertText("b0", 0, "x");
        throw new Error("boom");
      })
    ).toThrow("boom");

    // The removal rolls back over the removed-text tracking: the block and
    // its text stand restored, the partial write stands rolled back.
    expect(doc.getBlock(b1)).not.toBeNull();
    expect(doc.getText(b1)).toBe("keep");
    expect(doc.getText("b0")).toBe("");
    expect(doc.lastUpdatedAt).toBe(T1);
    expect(doc.canRedo).toBe(false);

    // The peer over the wire frames (setup + batch + rollback) converges on
    // the restored block and its text.
    const peer = loadPeer(base);
    for (const frame of frames) peer.applyUpdate(frame);
    expect(peer.getBlock(b1)).not.toBeNull();
    expect(peer.getText(b1)).toBe("keep");
    expect(peer.toJSON()).toEqual(doc.toJSON());
  });
});
