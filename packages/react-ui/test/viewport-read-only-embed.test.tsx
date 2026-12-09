// @vitest-environment jsdom
// The embed's pan/zoom gesture over the read-only stands (the `view` / the
// `published`'s modes): the picture's transform stands local, the doc's
// write stands off (the stale timer's cancel over the mode's switch, the
// gesture's no-replay into the edit's stand, the transform's keep over the
// switch).
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";
import type { EmbedBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";
type TestDoc = ReturnType<typeof createDoc>;
/** The persist's debounce rest (the 250 ms's guard + the margin). */
const DEBOUNCE_REST_MS = 320;
const SRC = "https://example.com/page";

const EMBED_SELECTOR = 'iframe[data-slot="docblocks/embed"]';
const ZOOM_IN_SELECTOR = "[data-slot='docblocks/embed-zoom-in']";

/** The seed: the embed + the trailing paragraph (the editor's tail
 *  guarantee's no-op over the mode's switch — the switch stands no doc's
 *  write of its own). */
function seedEmbedDoc(): TestDoc {
  const doc = createDoc({ id: "doc-vro-e1", createdAt: CREATED_AT });
  doc.insertBlock("embed", { kind: "iframe", src: SRC });
  doc.insertBlock("paragraph");
  return doc;
}

/** The embed block's attrs (the write's target's read). */
function embedAttrs(doc: TestDoc): Record<string, unknown> {
  const block = doc.getBlock(doc.getChildren(doc.meta.id)[0]!) as EmbedBlock | null;
  return (block?.attrs ?? {}) as Record<string, unknown>;
}

type StandMode = "edit" | "view" | "published";

/** Render the embed's doc over the stand; `stand` re-renders the same
 *  provider tree over a new mode (the provider's instance keeps). */
function renderStand(mode: StandMode) {
  const doc = seedEmbedDoc();
  const provider = (next: StandMode) => (
    <EditorProvider doc={doc} mode={next} publishedDoc={next === "published" ? doc : undefined}>
      <Editor />
    </EditorProvider>
  );
  const view = render(provider(mode));
  const iframe = view.container.querySelector<HTMLIFrameElement>(EMBED_SELECTOR);
  expect(iframe, "the embed's iframe over the stand").not.toBeNull();
  return {
    doc,
    iframe: iframe!,
    zoomIn: () => view.container.querySelector<HTMLButtonElement>(ZOOM_IN_SELECTOR)!,
    stand: (next: StandMode) => view.rerender(provider(next)),
  };
}

/** Wait the debounce's rest (the pending timer's stand window). */
async function rest(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_REST_MS));
  });
}

afterEach(() => {
  cleanup();
});

describe("the embed's read-only gestures (the local transform, the write's gate)", () => {
  it("preserves a pending zoom across unrelated attributes and adopts a peer zoom", async () => {
    const { doc, iframe, zoomIn } = renderStand("edit");
    const id = doc.getChildren(doc.meta.id)[0]!;
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(id, { src: "https://example.com/other" }));
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    await rest();
    expect(embedAttrs(doc).zoom).toBe(1.2);
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(id, { zoom: 1.5 }));
    await rest();
    expect(embedAttrs(doc).zoom).toBe(1.5);
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.5)");
  });

  it("retains a read-only local zoom across unrelated attributes", async () => {
    const { doc, iframe, zoomIn } = renderStand("view");
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(doc.getChildren(doc.meta.id)[0]!, { src: "https://example.com/other" }));
    await rest();
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    expect(embedAttrs(doc).zoom).toBeUndefined();
  });

  it("the zoom's gesture stands the local transform and no write over the view mode", async () => {
    const { doc, iframe, zoomIn } = renderStand("view");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    await act(async () => {
      fireEvent.click(zoomIn());
    });
    // The picture's transform stands (the gesture's stand over the
    // read-only's mode — the view stands, the write stands off).
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    await rest();
    // The doc stands untouched over the full debounce's rest: no attrs's
    // write, no doc's change (the read-only's gate).
    expect(embedAttrs(doc)).toEqual({ kind: "iframe", src: SRC });
    expect(changes).toBe(0);
    off();
  });

  it("the zoom's gesture stands the local transform and no write over the published stand", async () => {
    const { doc, iframe, zoomIn } = renderStand("published");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    await act(async () => {
      fireEvent.click(zoomIn());
    });
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    await rest();
    // The published's snapshot stands static: the gesture stands no write
    // into the snapshot's doc over the debounce's rest.
    expect(embedAttrs(doc)).toEqual({ kind: "iframe", src: SRC });
    expect(changes).toBe(0);
    off();
  });

  it("a pending write's timer stands cancelled over the switch into the read-only stand (the stale timer's guard)", async () => {
    const { doc, iframe, zoomIn, stand } = renderStand("edit");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    // The edit's stand's gesture arms the debounce's timer.
    await act(async () => {
      fireEvent.click(zoomIn());
    });
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The switch before the rest: the mode's change's cleanup cancels the
    // pending timer (the stale timer stands no write over the switch).
    stand("view");
    await rest();
    expect(embedAttrs(doc)).toEqual({ kind: "iframe", src: SRC });
    expect(changes).toBe(0);
    // The picture's transform keeps over the switch (the local view's stand).
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    off();
  });

  it("a read-only gesture's view stands no replayed write over the switch into edit (the transform's keep)", async () => {
    const { doc, iframe, zoomIn, stand } = renderStand("view");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    // The read-only's gesture: the local transform only.
    await act(async () => {
      fireEvent.click(zoomIn());
    });
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The switch into the edit's stand: the gesture's view never replays
    // into the doc over the rest (the gate's consume's stand), the
    // transform keeps.
    stand("edit");
    await rest();
    expect(embedAttrs(doc)).toEqual({ kind: "iframe", src: SRC });
    expect(changes).toBe(0);
    expect(iframe.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The edit's stand's own gesture stands the single write over the rest
    // (the write's stand's parity over the edit's mode).
    await act(async () => {
      fireEvent.click(zoomIn());
    });
    await rest();
    expect(embedAttrs(doc)).toEqual({ kind: "iframe", src: SRC, zoom: 1.44, panX: null, panY: null });
    expect(changes).toBe(1);
    off();
  });
});
