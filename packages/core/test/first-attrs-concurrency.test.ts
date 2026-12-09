import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

/**
 * Both replicas must retain both independently added attributes, including
 * when they start from a binary snapshot without an attributes map.
 */
describe("the first independent attrs of one block (the shared container)", () => {
  const deltaOf = (sender: Doc, receiver: Doc): Uint8Array => sender.encodeUpdate(Y.encodeStateVector(receiver.raw));

  /** Full bidirectional exchange, A→B then B→A. */
  const exchangeAB = (a: Doc, b: Doc): void => {
    b.applyUpdate(deltaOf(a, b));
    a.applyUpdate(deltaOf(b, a));
  };

  /** Each delta delivered twice (the duplicate delivery), in the given order. */
  const exchangeWithDuplicates = (a: Doc, b: Doc, order: "ab" | "ba"): void => {
    const ab = deltaOf(a, b);
    const ba = deltaOf(b, a);
    if (order === "ab") {
      b.applyUpdate(ab);
      b.applyUpdate(ab);
      a.applyUpdate(ba);
      a.applyUpdate(ba);
    } else {
      a.applyUpdate(ba);
      a.applyUpdate(ba);
      b.applyUpdate(ab);
      b.applyUpdate(ab);
    }
  };

  const attrsOf = (doc: Doc, id: string): Record<string, unknown> | undefined =>
    (doc.toJSON().blocks[id] as { attrs?: Record<string, unknown> })?.attrs;

  /** The block's raw-layer attrs container (null when it stands off). */
  const rawAttrsOf = (doc: Doc, id: string): Y.Map<unknown> | null => {
    const yblock = doc.raw.getMap("blocks").get(id);
    if (!(yblock instanceof Y.Map)) return null;
    const attrs = yblock.get("attrs");
    return attrs instanceof Y.Map ? attrs : null;
  };

  /** The block's raw map (the identity / the aux key material). */
  const rawBlockOf = (doc: Doc, id: string): Y.Map<unknown> => {
    const yblock = doc.raw.getMap("blocks").get(id);
    if (!(yblock instanceof Y.Map)) throw new Error(`no raw block: ${id}`);
    return yblock;
  };

  const identityOf = (block: Y.Map<unknown>): [number, number] => {
    const item = block._item;
    if (item === null) throw new Error("the block stands no identity item");
    return [item.id.client, item.id.clock];
  };

  const auxOf = (doc: Doc): Y.Map<unknown> => doc.raw.getMap("legacyAttrs");
  const markerKey = (identity: [number, number]): string => JSON.stringify(identity);
  const entryKey = (identity: [number, number], key: string): string => JSON.stringify([...identity, key]);

  /** The author's doc: one `code` block with no attrs (the first-attrs case). */
  const seedCode = (id: string): { base: Doc; codeId: string } => {
    const base = createDoc({ id });
    const codeId = base.insertBlock("code");
    base.insertText(codeId, 0, "hi");
    return { base, codeId };
  };

  /**
   * Real legacy bytes: the block's attrs map is removed from the saved
   * layout (the pre-eager writer's shape — the block stands no container at
   * all).
   */
  const legacyBytes = (doc: Doc, blockId: string): Uint8Array => {
    const yblock = doc.raw.getMap("blocks").get(blockId);
    if (yblock instanceof Y.Map) {
      const attrs = yblock.get("attrs");
      if (attrs instanceof Y.Map) yblock.delete("attrs");
    }
    return Y.encodeStateAsUpdate(doc.raw);
  };

  const bothStand = (a: Doc, b: Doc, codeId: string): void => {
    // Both independent first writes stand, exactly, on both replicas.
    expect(attrsOf(a, codeId)).toEqual({ caption: "by A", language: "ts" });
    expect(attrsOf(b, codeId)).toEqual({ caption: "by A", language: "ts" });
    // The replicas converge (the peers' exports stand equal).
    expect(a.toJSON()).toEqual(b.toJSON());
    // The reload (the converged state's re-save) keeps both.
    expect(attrsOf(loadDoc(a.encode()), codeId)).toEqual({ caption: "by A", language: "ts" });
    expect(attrsOf(loadDoc(b.encode()), codeId)).toEqual({ caption: "by A", language: "ts" });
    expect(validateDoc(a.toJSON())).toEqual([]);
  };

  it("new-form bytes (the eager shared container): the first writes merge, both orders, over the duplicates", () => {
    const { base, codeId } = seedCode("fa-cc-new");
    // The eager container stands in the raw layer (the shared struct the
    // concurrent first writes land in) and never materializes attrs in the
    // JSON.
    expect(rawAttrsOf(base, codeId) !== null).toBe(true);
    expect(attrsOf(base, codeId)).toBeUndefined();
    const bytes = base.encode();
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    b.updateBlock(codeId, { language: "ts" });
    exchangeWithDuplicates(a, b, "ab");
    bothStand(a, b, codeId);
    // The reverse delivery order (a fresh pair over the same bytes).
    const a2 = loadDoc(bytes);
    const b2 = loadDoc(bytes);
    a2.updateBlock(codeId, { caption: "by A" });
    b2.updateBlock(codeId, { language: "ts" });
    exchangeWithDuplicates(a2, b2, "ba");
    bothStand(a2, b2, codeId);
  });

  it("imported bytes (fromJSON): the import allocates the container; the first writes merge", () => {
    const { base, codeId } = seedCode("fa-cc-import");
    const imported = fromJSON(base.toJSON());
    // The import stands the eager container (the new block / import's
    // shared-struct stand).
    expect(rawAttrsOf(imported, codeId) !== null).toBe(true);
    expect(attrsOf(imported, codeId)).toBeUndefined();
    const bytes = imported.encode();
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    b.updateBlock(codeId, { language: "ts" });
    exchangeWithDuplicates(a, b, "ab");
    bothStand(a, b, codeId);
    const a2 = loadDoc(bytes);
    const b2 = loadDoc(bytes);
    a2.updateBlock(codeId, { caption: "by A" });
    b2.updateBlock(codeId, { language: "ts" });
    exchangeWithDuplicates(a2, b2, "ba");
    bothStand(a2, b2, codeId);
  });

  it("legacy bytes (the mapless stand): the first writes merge, the mirror + the aux entry stand", () => {
    const { base, codeId } = seedCode("fa-cc-legacy");
    const bytes = legacyBytes(base, codeId);
    // The bytes truly stand no attrs map (the legacy shape).
    expect(rawAttrsOf(loadDoc(bytes), codeId)).toBeNull();
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    b.updateBlock(codeId, { language: "ts" });
    // The first write stands the canonical mirror (the old readers and the
    // raw consumers stand the nested attrs — the old client's read path)
    // AND the aux entry (the fallback a losing container creation stands).
    const identity = identityOf(rawBlockOf(a, codeId));
    const auxA = auxOf(a);
    expect(rawAttrsOf(a, codeId)?.get("caption")).toBe("by A");
    expect(auxA.get(markerKey(identity))).toBe(codeId);
    expect(auxA.get(entryKey(identity, "caption"))).toBe("by A");
    exchangeWithDuplicates(a, b, "ab");
    bothStand(a, b, codeId);
    // The aux entry stands on the peer too (the shared struct converges).
    expect(auxOf(b).get(entryKey(identity, "caption"))).toBe("by A");
    // The export holds each attr once under `attrs` (the stand is not an
    // additive top-level duplicate).
    const blockA = a.toJSON().blocks[codeId] as Record<string, unknown>;
    expect(blockA).toEqual({
      type: "code",
      attrs: { caption: "by A", language: "ts" },
      content: [{ text: "hi", marks: {} }],
    });
    expect("caption" in blockA).toBe(false);
    expect("language" in blockA).toBe(false);
  });

  it("legacy bytes: the reverse delivery order merges identically", () => {
    const { base, codeId } = seedCode("fa-cc-legacy-rev");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    b.updateBlock(codeId, { language: "ts" });
    exchangeWithDuplicates(a, b, "ba");
    bothStand(a, b, codeId);
  });

  it("legacy bytes: a same-key race converges to one deterministic value on every replica", () => {
    const { base, codeId } = seedCode("fa-cc-legacy-key");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "a-value" });
    b.updateBlock(codeId, { caption: "b-value" });
    exchangeAB(a, b);
    const captionA = attrsOf(a, codeId)?.caption;
    // The container is authoritative per key (the aux entry stands the
    // same value it mirrored): one of the two values stands, identically on
    // both replicas (the convergence, not a per-peer divergence).
    expect(["a-value", "b-value"]).toContain(captionA);
    expect(attrsOf(b, codeId)?.caption).toBe(captionA);
    expect(a.toJSON()).toEqual(b.toJSON());
    expect(attrsOf(loadDoc(a.encode()), codeId)?.caption).toBe(captionA);
  });

  it("legacy bytes: the pre-eager peer's container creation — the stand's key stands, the convergence is deterministic", () => {
    const { base, codeId } = seedCode("fa-cc-legacy-old");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" }); // the new client's stand write
    // b stands the pre-eager client's write: it creates its OWN container
    // (the legacy shape's only write path) with its own key.
    const bBlock = rawBlockOf(b, codeId);
    const oldContainer = new Y.Map<unknown>();
    oldContainer.set("language", "ts");
    bBlock.set("attrs", oldContainer);
    exchangeAB(a, b);
    // The stand's key stands on every replica and the reload (the aux
    // struct is shared — a losing container creation orphans no aux
    // entry). The old client's key stands where its container won the
    // shared key; the replicas and the reload stand the same resolution
    // either way.
    expect(attrsOf(a, codeId)?.caption).toBe("by A");
    expect(attrsOf(b, codeId)?.caption).toBe("by A");
    expect(attrsOf(loadDoc(a.encode()), codeId)?.caption).toBe("by A");
    expect(a.toJSON()).toEqual(b.toJSON());
    expect(loadDoc(a.encode()).toJSON()).toEqual(a.toJSON());
  });

  it("legacy bytes: the undo of a first write keeps the other replica's attr", () => {
    const { base, codeId } = seedCode("fa-cc-legacy-undo");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    b.updateBlock(codeId, { language: "ts" });
    exchangeAB(a, b);
    a.undo();
    expect(attrsOf(a, codeId)).toEqual({ language: "ts" });
    // The undo of the stand's first write clears the mirror AND the aux
    // entry (one transaction, one undo step).
    const identity = identityOf(rawBlockOf(a, codeId));
    expect(auxOf(a).get(entryKey(identity, "caption"))).toBeUndefined();
    // The undo rides the exchange: B stands the same resolution.
    b.applyUpdate(a.encode());
    expect(attrsOf(b, codeId)).toEqual({ language: "ts" });
    expect(attrsOf(loadDoc(a.encode()), codeId)).toEqual({ language: "ts" });
  });

  it("legacy bytes: the stand removal (removeBlockAttr) is a one-step clear; the absent key stands the no-op", () => {
    const { base, codeId } = seedCode("fa-cc-legacy-remove");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    a.updateBlock(codeId, { caption: "by A" });
    const identity = identityOf(rawBlockOf(a, codeId));
    const stamp = a.lastUpdatedAt;
    const changes: unknown[] = [];
    const off = a.onChange((change) => changes.push(change));
    // The absent key: the no-op stand (no write, no event, no stamp).
    a.removeBlockAttr(codeId, "language");
    expect(changes).toEqual([]);
    expect(a.lastUpdatedAt).toBe(stamp);
    // The layout key is no removal target (the no-op guard stands the
    // declared attrs only — the block's own fields survive).
    a.removeBlockAttr(codeId, "content");
    expect(a.getText(codeId)).toBe("hi");
    expect(changes).toEqual([]);
    // The stand's real removal: the aux entry goes with the mirror (one
    // step, undoable, no stale fallback stands).
    a.removeBlockAttr(codeId, "caption");
    expect(attrsOf(a, codeId)).toBeUndefined();
    expect(auxOf(a).get(entryKey(identity, "caption"))).toBeUndefined();
    off();
    a.undo();
    expect(attrsOf(a, codeId)).toEqual({ caption: "by A" });
    expect(validateDoc(a.toJSON())).toEqual([]);
  });
});
