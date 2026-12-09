// @vitest-environment jsdom
// The view-mode paste gating (the useTextInner's guard): over the
// read-only modes (view / published) the block's paste gesture stands the
// no-op — no clipboard read, no doc write, no preventDefault — while the
// edit mode's paste continuity is unchanged (text block and the cell's own
// content layer).
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import type { EditorProviderProps } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

type ModeProp = Pick<EditorProviderProps, "mode">;

/** The provider's mode prop (the published's stand carries the snapshot). */
function modeProps(doc: ReturnType<typeof createDoc>, mode?: ModeProp): Partial<EditorProviderProps> {
  return mode === undefined ? {} : mode.mode === "published" ? { ...mode, publishedDoc: doc } : mode;
}

/** Render a doc with one paragraph ("hello") under the given mode. */
function renderParagraph(mode?: ModeProp) {
  const doc = createDoc({ id: "doc-vpg-1", createdAt: CREATED_AT });
  const paragraphId = doc.insertBlock("paragraph");
  doc.insertText(paragraphId, 0, "hello");
  render(
    <EditorProvider doc={doc} {...modeProps(doc, mode)}>
      <Editor />
    </EditorProvider>
  );
  const wrapper = document.querySelector<HTMLElement>(
    `[data-block-id="${paragraphId}"]:not([data-slot="docblocks/row"])`
  );
  expect(wrapper, "the paragraph should render").not.toBeNull();
  const inner = wrapper!.querySelector<HTMLElement>('[data-slot="docblocks/block-content"]');
  expect(inner, "the wrapper should carry the inner").not.toBeNull();
  return { doc, paragraphId, inner: inner! };
}

/** Render a 1x2 table whose first cell carries its own text ("cell"). */
function renderCellDoc(mode?: ModeProp) {
  const doc = createDoc({ id: "doc-vpg-2", createdAt: CREATED_AT });
  const tableId = doc.insertBlock("table", { cols: 2 });
  const rowId = doc.insertBlock("table-row", undefined, { parent: tableId });
  const cellId = doc.insertBlock("table-cell", undefined, { parent: rowId });
  doc.insertBlock("table-cell", undefined, { parent: rowId });
  doc.insertText(cellId, 0, "cell");
  render(
    <EditorProvider doc={doc} {...modeProps(doc, mode)}>
      <Editor />
    </EditorProvider>
  );
  const inner = document.querySelector<HTMLElement>(
    `td[data-block-id="${cellId}"] [data-slot="docblocks/block-content"]`
  );
  expect(inner, "the cell's content layer should render").not.toBeNull();
  return { doc, cellId, inner: inner! };
}

/** Place the DOM caret at `offset` of the element's first text node. */
function caretAt(el: HTMLElement, offset: number): void {
  const textNode = Array.from(el.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
  expect(textNode, "the element should carry a text node").not.toBeNull();
  const range = document.createRange();
  range.setStart(textNode!, offset);
  range.collapse(true);
  const selection = window.getSelection();
  expect(selection).not.toBeNull();
  selection!.removeAllRanges();
  selection!.addRange(range);
}

/**
 * Dispatch a paste event over a tracked clipboard: `getData` is a spy, so
 * an un-gated handler's clipboard read is observable.
 */
function dispatchTrackedPaste(el: HTMLElement, plainText: string, htmlText = "") {
  const getData = vi.fn((format: string) => (format === "text/plain" ? plainText : htmlText));
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData } });
  act(() => {
    el.dispatchEvent(event);
  });
  return { getData, event };
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

describe("the view-mode paste gating", () => {
  it("a text block stands no clipboard read and no write over the view mode", () => {
    const { doc, paragraphId, inner } = renderParagraph({ mode: "view" });
    caretAt(inner, 5);

    const { getData, event } = dispatchTrackedPaste(inner, "injected", "<p>injected</p>");

    // The guard stands before the gesture: no clipboard read at all, no
    // suppressed default, and the doc is untouched.
    expect(getData).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(doc.getText(paragraphId)).toBe("hello");
  });

  it("a cell's content layer stands no clipboard read and no write over the published mode", () => {
    const { doc, cellId, inner } = renderCellDoc({ mode: "published" });
    caretAt(inner, 4);

    const { getData, event } = dispatchTrackedPaste(inner, "injected", "<b>injected</b>");

    expect(getData).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
    expect(doc.getText(cellId)).toBe("cell");
  });
});

describe("the edit-mode paste continuity", () => {
  it("a text block pastes as before (the payload reads and lands)", () => {
    const { doc, paragraphId, inner } = renderParagraph();
    caretAt(inner, 5);

    const { getData } = dispatchTrackedPaste(inner, "!");

    expect(getData).toHaveBeenCalled();
    expect(doc.getText(paragraphId)).toBe("hello!");
  });

  it("a cell's content layer pastes as before (the plain payload lands)", () => {
    const { doc, cellId, inner } = renderCellDoc();
    caretAt(inner, 4);

    const { getData } = dispatchTrackedPaste(inner, "!", "<b>!</b>");

    expect(getData).toHaveBeenCalled();
    expect(doc.getText(cellId)).toBe("cell!");
  });
});
