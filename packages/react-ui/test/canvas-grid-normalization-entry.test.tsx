// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc, loadDoc, openDoc } from "docblocks-core";

import { useGridNormalization } from "../src/canvas/canvas-view/use-grid-normalization";
import { createEditorStore } from "../src/state";

afterEach(cleanup);

function oldScene() {
  const doc = createDoc({ id: "entry" });
  const surface = doc.insertBlock("surface");
  const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
  doc.setGeometry(shape, { x: 7, y: 3, w: 97, h: 63 });
  return { doc: loadDoc(doc.encode()), shape };
}

describe("canvas normalization entry", () => {
  it("does not write in view, runs on edit entry only, and keeps undo history", () => {
    const { doc, shape } = oldScene();
    const store = createEditorStore(doc);
    const before = doc.encode();
    const { rerender } = renderHook(({ view }) => useGridNormalization(doc, store, "entry", true, view), {
      initialProps: { view: true },
    });
    expect(doc.encode()).toEqual(before);
    rerender({ view: false });
    expect(doc.getBlock(shape)?.geometry).toEqual({ x: 10, y: 0, w: 100, h: 60 });
    doc.setGeometry(shape, { x: 27 });
    rerender({ view: false });
    expect(doc.getBlock(shape)?.geometry?.x).toBe(27);
    doc.undo();
    expect(doc.getBlock(shape)?.geometry?.x).toBe(10);
    doc.setGeometry(shape, { x: 27 });
    const fresh = createEditorStore(doc).getState();
    store.setState({ blocks: fresh.blocks, rootChildren: fresh.rootChildren });
    rerender({ view: true });
    expect(doc.getBlock(shape)?.geometry?.x).toBe(27);
    rerender({ view: false });
    expect(doc.getBlock(shape)?.geometry?.x).toBe(30);
  });

  it("waits for delayed open state", () => {
    const { doc: source, shape } = oldScene();
    const doc = openDoc({ id: "entry" });
    const store = createEditorStore(doc);
    const { rerender } = renderHook(({ ready }) => useGridNormalization(doc, store, "entry", ready, false), {
      initialProps: { ready: false },
    });
    doc.applyUpdate(source.encode());
    rerender({ ready: true });
    expect(doc.getBlock(shape)?.geometry?.x).toBe(10);
  });

  it("uses peer geometry newer than the unsubscribed store", () => {
    const { doc, shape } = oldScene();
    const store = createEditorStore(doc);
    const peer = loadDoc(doc.encode());
    peer.setGeometry(shape, { x: 47 });
    doc.applyUpdate(peer.encode());
    const serialize = vi.spyOn(doc, "toJSON");
    renderHook(() => useGridNormalization(doc, store, "entry", true, false));
    expect(doc.getBlock(shape)?.geometry?.x).toBe(50);
    expect(serialize).not.toHaveBeenCalled();
  });

  it("snaps a port on an implicit box without creating geometry", () => {
    const doc = createDoc({ id: "entry" });
    const surface = doc.insertBlock("surface");
    const shape = doc.insertBlock("shape", { variant: "rect" }, { parent: surface });
    const connector = doc.insertBlock(
      "connector",
      { start: { blockId: shape, port: "north", portT: 0.34 }, end: { x: 0, y: 0 } },
      { parent: surface }
    );
    const store = createEditorStore(doc);
    renderHook(() => useGridNormalization(doc, store, "entry", true, false));
    expect(doc.getBlock(shape)?.geometry).toBeUndefined();
    const block = doc.getBlock(connector);
    expect(block?.type === "connector" && block.attrs.start).toEqual({ blockId: shape, port: "north", portT: 0.3 });
  });

  it("repairs healthy geometry when another connector has malformed attrs", () => {
    const { doc, shape } = oldScene();
    const surface = doc.getChildren("entry")[0]!;
    const connector = doc.insertBlock(
      "connector",
      { start: { x: 0, y: 0 }, end: { x: 13, y: 17 } },
      { parent: surface }
    );
    doc.raw.transact(() => {
      const block = doc.raw.getMap("blocks").get(connector) as { get(key: string): unknown };
      (block.get("attrs") as { set(key: string, value: unknown): void }).set("sectors", [{ axis: "future" }]);
    });
    const store = createEditorStore(doc);
    renderHook(() => useGridNormalization(doc, store, "entry", true, false));
    expect(doc.getBlock(shape)?.geometry?.x).toBe(10);
    const block = doc.getBlock(connector);
    expect(block?.type === "connector" && block.attrs.end).toEqual({ x: 13, y: 17 });
  });

  it("preserves future attrs while applying a valid connector patch", () => {
    const doc = createDoc({ id: "entry" });
    const surface = doc.insertBlock("surface");
    const connector = doc.insertBlock(
      "connector",
      { start: { x: 0, y: 0 }, end: { x: 13, y: 17 } },
      { parent: surface }
    );
    doc.raw.transact(() => {
      const block = doc.raw.getMap("blocks").get(connector) as { get(key: string): unknown };
      (block.get("attrs") as { set(key: string, value: unknown): void }).set("future", "preserved");
    });
    renderHook(() => useGridNormalization(doc, createEditorStore(doc), "entry", true, false));
    const block = doc.getBlock(connector);
    expect(block?.type === "connector" && block.attrs.end).toEqual({ x: 10, y: 20 });
    expect(block?.type === "connector" && (block.attrs as unknown as Record<string, unknown>).future).toBe("preserved");
  });

  it("converges when two peers enter before exchanging updates", () => {
    const { doc: source, shape } = oldScene();
    const a = loadDoc(source.encode());
    const b = loadDoc(source.encode());
    const sa = createEditorStore(a),
      sb = createEditorStore(b);
    renderHook(() => useGridNormalization(a, sa, "entry", true, false));
    renderHook(() => useGridNormalization(b, sb, "entry", true, false));
    const updateA = a.encode(),
      updateB = b.encode();
    a.applyUpdate(updateB);
    b.applyUpdate(updateA);
    expect(a.getBlock(shape)?.geometry).toEqual(b.getBlock(shape)?.geometry);
    expect(a.getBlock(shape)?.geometry?.x).toBe(10);
  });
});
