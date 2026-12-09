// @vitest-environment jsdom
// The mermaid viewport's pan/zoom gesture over the read-only stands (the
// `view` / the `published`'s modes): the picture's transform stands local,
// the doc's write stands off (the stale timer's cancel over the mode's
// switch, the gesture's no-replay into the edit's stand, the transform's
// keep over the switch).
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";
import type { BlockId, CodeBlock } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { MermaidCodeRenderer } from "../src/mermaid/index";

const CREATED_AT = "2026-10-11T00:00:00.000Z";
type TestDoc = ReturnType<typeof createDoc>;
/** The persist's debounce rest (the 250 ms's guard + the margin). */
const DEBOUNCE_REST_MS = 320;

const LAYER_SELECTOR = '[data-slot="docblocks/mermaid-viewport-layer"]';
const ZOOM_IN_SELECTOR = '[data-slot="docblocks/mermaid-zoom-in"]';

/** The mermaid code block of a fresh doc (the preview's mode's stand). */
function mermaidDoc(): TestDoc {
  const doc = createDoc({ id: "doc-vro-m1", createdAt: CREATED_AT });
  doc.insertText(doc.insertBlock("code", { language: "mermaid", mermaidMode: "preview" }), 0, "graph TD\n A-->B");
  return doc;
}

function firstBlockId(doc: TestDoc): BlockId {
  return doc.getChildren(doc.meta.id)[0]!;
}

/** The code block's attrs (the write's target's read). */
function codeAttrs(doc: TestDoc): Record<string, unknown> {
  const block = doc.getBlock(firstBlockId(doc)) as CodeBlock | null;
  return (block?.attrs ?? {}) as Record<string, unknown>;
}

type StandMode = "edit" | "view" | "published";

/** Render the mermaid's doc over the stand; `stand` re-renders the same
 *  provider tree over a new mode (the provider's instance keeps). */
function renderStand(mode: StandMode) {
  const doc = mermaidDoc();
  const provider = (next: StandMode) => (
    <EditorProvider
      doc={doc}
      mode={next}
      publishedDoc={next === "published" ? doc : undefined}
      blockRenderers={{ code: MermaidCodeRenderer }}
    >
      <Editor />
    </EditorProvider>
  );
  const view = render(provider(mode));
  const layer = view.container.querySelector<HTMLElement>(LAYER_SELECTOR);
  expect(layer, "the viewport's layer over the preview's stand").not.toBeNull();
  return {
    doc,
    layer: layer!,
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

describe("the mermaid viewport's read-only gestures (the local transform, the write's gate)", () => {
  it("preserves a pending zoom across unrelated attributes and adopts a peer zoom", async () => {
    const { doc, layer, zoomIn } = renderStand("edit");
    const id = firstBlockId(doc);
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(id, { wrap: true }));
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    await rest();
    expect(codeAttrs(doc).zoom).toBe(1.2);
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(id, { zoom: 1.5 }));
    await rest();
    expect(codeAttrs(doc).zoom).toBe(1.5);
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.5)");
  });

  it("retains a read-only local zoom across unrelated attributes", async () => {
    const { doc, layer, zoomIn } = renderStand("view");
    fireEvent.click(zoomIn());
    act(() => doc.updateBlock(firstBlockId(doc), { wrap: true }));
    await rest();
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    expect(codeAttrs(doc).zoom).toBeUndefined();
  });

  it("the zoom's gesture stands the local transform and no write over the view mode", async () => {
    const { doc, layer, zoomIn } = renderStand("view");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    fireEvent.click(zoomIn());
    // The picture's transform stands (the gesture's stand over the
    // read-only's mode — the view stands, the write stands off).
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    await rest();
    // The doc stands untouched over the full debounce's rest: no attrs's
    // write, no doc's change (the read-only's gate).
    expect(codeAttrs(doc)).toEqual({ language: "mermaid", mermaidMode: "preview" });
    expect(changes).toBe(0);
    off();
  });

  it("the zoom's gesture stands the local transform and no write over the published stand", async () => {
    const { doc, layer, zoomIn } = renderStand("published");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    fireEvent.click(zoomIn());
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    await rest();
    // The published's snapshot stands static: the gesture stands no write
    // into the snapshot's doc over the debounce's rest.
    expect(codeAttrs(doc)).toEqual({ language: "mermaid", mermaidMode: "preview" });
    expect(changes).toBe(0);
    off();
  });

  it("the drag-pan's gesture stands the local transform and no write over the view mode", async () => {
    const { doc, layer } = renderStand("view");
    const wrapper = layer.parentElement!;
    // The jsdom's no-pointer-capture's stand (the browser API's stub).
    wrapper.setPointerCapture = vi.fn();
    wrapper.releasePointerCapture = vi.fn();
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    fireEvent.pointerDown(wrapper, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(wrapper, { clientX: 130, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(wrapper, { clientX: 130, clientY: 100, pointerId: 1 });
    // The pan's stand (the jsdom's zero box's clamp's no-op — the raw's
    // delta's stand over the transform).
    expect(layer.style.transform).toBe("translate(30px, 0px) scale(1)");

    await rest();
    expect(codeAttrs(doc)).toEqual({ language: "mermaid", mermaidMode: "preview" });
    expect(changes).toBe(0);
    off();
  });

  it("a pending write's timer stands cancelled over the switch into the read-only stand (the stale timer's guard)", async () => {
    const { doc, layer, zoomIn, stand } = renderStand("edit");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    // The edit's stand's gesture arms the debounce's timer.
    fireEvent.click(zoomIn());
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The switch before the rest: the mode's change's cleanup cancels the
    // pending timer (the stale timer stands no write over the switch).
    stand("view");
    await rest();
    expect(codeAttrs(doc)).toEqual({ language: "mermaid", mermaidMode: "preview" });
    expect(changes).toBe(0);
    // The picture's transform keeps over the switch (the local view's stand).
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");
    off();
  });

  it("a read-only gesture's view stands no replayed write over the switch into edit (the transform's keep)", async () => {
    const { doc, layer, zoomIn, stand } = renderStand("view");
    let changes = 0;
    const off = doc.onChange(() => {
      changes += 1;
    });

    // The read-only's gesture: the local transform only.
    fireEvent.click(zoomIn());
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The switch into the edit's stand: the gesture's view never replays
    // into the doc over the rest (the gate's consume's stand), the
    // transform keeps.
    stand("edit");
    await rest();
    expect(codeAttrs(doc)).toEqual({ language: "mermaid", mermaidMode: "preview" });
    expect(changes).toBe(0);
    expect(layer.style.transform).toBe("translate(0px, 0px) scale(1.2)");

    // The edit's stand's own gesture stands the single write over the rest
    // (the write's stand's parity over the edit's mode).
    fireEvent.click(zoomIn());
    await waitFor(() => expect(codeAttrs(doc).zoom).toBe(1.44), { timeout: 2_000 });
    expect(codeAttrs(doc)).toEqual({
      language: "mermaid",
      mermaidMode: "preview",
      zoom: 1.44,
      panX: null,
      panY: null,
    });
    expect(changes).toBe(1);
    off();
  });
});
