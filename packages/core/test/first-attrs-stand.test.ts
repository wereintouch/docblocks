// Legacy attribute storage provides a
// non-colliding fallback of a saved block that predates the eager attrs
// container. The aux entries are keyed by the block's immutable Yjs identity
// (a same-id recreation stands a new identity), the canonical container is
// authoritative per key, and an additive top-level field stands apart from
// the same-named attr (never re-interpreted into it — the forward
// top-level addition's round trip).
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { InvalidAttrsError, createDoc, fromJSON, loadDoc } from "../src/core";
import type { Doc } from "../src/core";
import { validateDoc } from "../src/schema";

const attrsOf = (doc: Doc, id: string): Record<string, unknown> | undefined =>
  (doc.toJSON().blocks[id] as { attrs?: Record<string, unknown> })?.attrs;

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

/** The author's doc: one `code` block (the first-attrs case). */
const seedCode = (id: string): { base: Doc; codeId: string } => {
  const base = createDoc({ id });
  const codeId = base.insertBlock("code");
  base.insertText(codeId, 0, "hi");
  return { base, codeId };
};

/** Real legacy bytes: the block's attrs map is removed from the saved layout. */
const legacyBytes = (doc: Doc, blockId: string): Uint8Array => {
  const yblock = doc.raw.getMap("blocks").get(blockId);
  if (yblock instanceof Y.Map) {
    const attrs = yblock.get("attrs");
    if (attrs instanceof Y.Map) yblock.delete("attrs");
  }
  return Y.encodeStateAsUpdate(doc.raw);
};

/** Stands one aux entry the raw layer (marker + entry, no container — the aux-only state). */
const rawAuxEntry = (doc: Doc, blockId: string, key: string, value: unknown): void => {
  const identity = identityOf(rawBlockOf(doc, blockId));
  doc.raw.transact(() => {
    const aux = auxOf(doc);
    aux.set(markerKey(identity), blockId);
    aux.set(entryKey(identity, key), value);
  });
};

const deltaOf = (sender: Doc, receiver: Doc): Uint8Array => sender.encodeUpdate(Y.encodeStateVector(receiver.raw));

describe("the legacy attrs stand (the aux dual storage)", () => {
  it("an additive top-level field stands apart from the same-named attr (the exact coexistence)", () => {
    const { base, codeId } = seedCode("fa-stand-coexist");
    const a = loadDoc(legacyBytes(base, codeId));
    // A future minor's additive top-level field stands a name the type also
    // declares as an attr (the caption): it is set on the block's own map.
    rawBlockOf(a, codeId).set("caption", "top-level field");
    // The attr write stands the mirror + the aux entry — never the
    // top-level key (no reinterpretation of the additive field).
    a.updateBlock(codeId, { caption: "the attr" });
    const identity = identityOf(rawBlockOf(a, codeId));
    expect(auxOf(a).get(entryKey(identity, "caption"))).toBe("the attr");
    // The export stands the two apart: the additive field stays a
    // top-level block field, the attr stands under `attrs`.
    const blockA = a.toJSON().blocks[codeId] as Record<string, unknown>;
    expect(blockA.caption).toBe("top-level field");
    expect(blockA.attrs).toEqual({ caption: "the attr" });
    // The JSON round trip keeps both apart (the import stands the additive
    // field as-is, the attr into the eager container).
    const imported = fromJSON(a.toJSON());
    const blockB = imported.toJSON().blocks[codeId] as Record<string, unknown>;
    expect(blockB.caption).toBe("top-level field");
    expect(blockB.attrs).toEqual({ caption: "the attr" });
    // The binary round trip keeps both apart too (the aux stand rides the
    // raw layer; the top-level field rides the block map).
    const reloaded = loadDoc(a.encode());
    const blockC = reloaded.toJSON().blocks[codeId] as Record<string, unknown>;
    expect(blockC.caption).toBe("top-level field");
    expect(blockC.attrs).toEqual({ caption: "the attr" });
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("the same-id recreation stands a new identity (no stand residue, the sweep is clean)", () => {
    const { base, codeId } = seedCode("fa-stand-recreate");
    const a = loadDoc(legacyBytes(base, codeId));
    a.updateBlock(codeId, { caption: "by A" });
    const identity = identityOf(rawBlockOf(a, codeId));
    expect(auxOf(a).get(entryKey(identity, "caption"))).toBe("by A");
    // The removal sweeps the stand (the marker + the entries of the dead
    // identity).
    a.removeBlock(codeId);
    expect(auxOf(a).has(markerKey(identity))).toBe(false);
    expect(auxOf(a).get(entryKey(identity, "caption"))).toBeUndefined();
    // The recreation stands the same string id but a NEW identity: no stale
    // entry stands over it, the block stands no attrs.
    const recreated = a.insertBlock("code", undefined, { id: codeId });
    expect(recreated).toBe(codeId);
    const newIdentity = identityOf(rawBlockOf(a, codeId));
    expect(newIdentity).not.toEqual(identity);
    expect(attrsOf(a, codeId)).toBeUndefined();
    const block = a.toJSON().blocks[codeId] as Record<string, unknown>;
    expect("attrs" in block).toBe(false);
    // The reload stands the same clean state.
    const reloaded = loadDoc(a.encode());
    expect(attrsOf(reloaded, codeId)).toBeUndefined();
    expect(validateDoc(reloaded.toJSON())).toEqual([]);
  });

  it("the type change sweeps the stand (the carried-over attr stands in the new container, once)", () => {
    // The carrying transition: the target declares the attr — the fallback
    // value (the snapshot read stands it) stands in the fresh container.
    const quoteBase = createDoc({ id: "fa-stand-typechange" });
    const quoteId = quoteBase.insertBlock("quote");
    const q = loadDoc(legacyBytes(quoteBase, quoteId));
    q.updateBlock(quoteId, { align: "center" });
    const qIdentity = identityOf(rawBlockOf(q, quoteId));
    // The type change carries the target-declared attrs into the fresh
    // container and sweeps the stand (a stale entry would stand a duplicate
    // fallback over the container's own entry).
    q.changeBlockType(quoteId, "paragraph");
    expect(attrsOf(q, quoteId)).toEqual({ align: "center" });
    expect(auxOf(q).has(markerKey(qIdentity))).toBe(false);
    expect(auxOf(q).get(entryKey(qIdentity, "align"))).toBeUndefined();
    // The reload stands the carried-over attrs (the JSON's round trip).
    const reloaded = loadDoc(q.encode());
    expect(attrsOf(reloaded, quoteId)).toEqual({ align: "center" });
    expect(validateDoc(reloaded.toJSON())).toEqual([]);

    // The non-carrying transition drops the attr (the target spec's
    // whitelist) with a clean sweep.
    const { base, codeId } = seedCode("fa-stand-typechange2");
    const doc2 = loadDoc(legacyBytes(base, codeId));
    doc2.updateBlock(codeId, { caption: "by A" });
    const identity2 = identityOf(rawBlockOf(doc2, codeId));
    expect(auxOf(doc2).get(entryKey(identity2, "caption"))).toBe("by A");
    doc2.changeBlockType(codeId, "paragraph");
    expect(attrsOf(doc2, codeId)).toBeUndefined();
    expect(auxOf(doc2).has(markerKey(identity2))).toBe(false);
  });

  it("the command invariants see the fallback (the cross-field rule, the no-op guard, the real removal)", () => {
    // The embed's kind x src rule stands over the fallback-only src: the
    // legacy embed stands its attrs in the aux (no container — the load's
    // projection stands them, the strict validator keeps the document
    // valid), and the post-patch merge must see the unsafe src — a
    // rejection.
    const embedBase = createDoc({ id: "fa-stand-inv-embed" });
    const embedId = embedBase.insertBlock("embed", { kind: "iframe", src: "https://safe.example/p" });
    const embedIdentity = identityOf(rawBlockOf(embedBase, embedId));
    embedBase.raw.transact(() => {
      const aux = auxOf(embedBase);
      aux.set(markerKey(embedIdentity), embedId);
      aux.set(entryKey(embedIdentity, "kind"), "iframe");
      aux.set(entryKey(embedIdentity, "src"), "https://safe.example/p");
    });
    const embedBytes = legacyBytes(embedBase, embedId);
    const e = loadDoc(embedBytes);
    rawAuxEntry(e, embedId, "src", "javascript:alert(1)");
    expect(e.getBlock(embedId)).toMatchObject({ attrs: { kind: "iframe", src: "javascript:alert(1)" } });
    expect(() => e.updateBlock(embedId, { kind: "github" })).toThrow(InvalidAttrsError);
    // A safe fallback src passes the same rule (the fallback feeds the
    // merge, not just the rejection).
    const e2 = loadDoc(embedBytes);
    e2.updateBlock(embedId, { kind: "github" });
    expect(attrsOf(e2, embedId)).toMatchObject({ kind: "github", src: "https://safe.example/p" });

    // The no-op guard stands the aux entry: the aux-only removal is a real
    // removal (one step, undoable), the absent key the no-op stand.
    const { base, codeId } = seedCode("fa-stand-inv-remove");
    const c = loadDoc(legacyBytes(base, codeId));
    rawAuxEntry(c, codeId, "caption", "by aux");
    expect(attrsOf(c, codeId)).toEqual({ caption: "by aux" });
    const stamp = c.lastUpdatedAt;
    const changes: unknown[] = [];
    const off = c.onChange((change) => changes.push(change));
    c.removeBlockAttr(codeId, "language");
    expect(changes).toEqual([]);
    expect(c.lastUpdatedAt).toBe(stamp);
    c.removeBlockAttr(codeId, "caption");
    expect(attrsOf(c, codeId)).toBeUndefined();
    const codeIdentity = identityOf(rawBlockOf(c, codeId));
    expect(auxOf(c).get(entryKey(codeIdentity, "caption"))).toBeUndefined();
    expect(changes.length).toBe(1);
    off();
    c.undo();
    expect(attrsOf(c, codeId)).toEqual({ caption: "by aux" });
  });

  it("the aux-only arrival reports the block to the change consumers", () => {
    const { base, codeId } = seedCode("fa-stand-events");
    const bytes = legacyBytes(base, codeId);
    const a = loadDoc(bytes);
    const b = loadDoc(bytes);
    const changes: unknown[] = [];
    const off = b.onChange((change) => changes.push(change));
    // A pure aux write (the stand entry, the canonical container stands
    // unchanged): the aux observer stands the block's report.
    const identity = identityOf(rawBlockOf(a, codeId));
    a.raw.transact(() => {
      const aux = auxOf(a);
      aux.set(markerKey(identity), codeId);
      aux.set(entryKey(identity, "caption"), "by aux");
    });
    b.applyUpdate(deltaOf(a, b));
    off();
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.some((change) => (change as { blockIds: string[] }).blockIds.includes(codeId))).toBe(true);
    // The snapshot read stands the fallback value.
    expect(attrsOf(b, codeId)).toEqual({ caption: "by aux" });
  });
});
