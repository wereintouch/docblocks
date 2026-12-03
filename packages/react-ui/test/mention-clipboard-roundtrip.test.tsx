// @vitest-environment jsdom
// The mention chip's clipboard round-trip: the html payload carries the
// target's identity (`data-mention` + `data-mention-id`), the rich paste
// re-stands the mark over that span, and a half-stated span (no id / an
// unknown kind) degrades to its text.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";
import type { BlockId } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

const CREATED_AT = "2026-10-10T00:00:00.000Z";
type TestDoc = ReturnType<typeof createDoc>;

/** A paragraph carrying the mention run ("ChipWord" → the doc `d-42`) and a
 * trailing plain run. */
function renderMentionDoc(): { doc: TestDoc; block: BlockId } {
  const doc = createDoc({ id: "doc-mention-clipboard", createdAt: CREATED_AT });
  const block = doc.insertBlock("paragraph");
  doc.transact(() => {
    doc.insertText(block, 0, "ChipWord trailing");
    doc.setMark(block, 0, 8, { type: "mention", kind: "doc", id: "d-42" });
  });
  render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  return { doc, block };
}

/** An empty paragraph's render (the paste's stand). */
function renderEmptyDoc(text = ""): { doc: TestDoc; inner: HTMLElement } {
  const doc = createDoc({ id: "doc-mention-paste", createdAt: CREATED_AT });
  const block = doc.insertBlock("paragraph");
  if (text !== "") doc.insertText(block, 0, text);
  render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const inner = document.querySelector<HTMLElement>(`[data-block-id="${block}"][data-slot="docblocks/block-content"]`);
  if (inner === null) throw new Error("the paragraph's inner is missing");
  return { doc, inner };
}

/** The block's inner editable. */
function innerOf(block: BlockId): HTMLElement {
  const inner = document.querySelector<HTMLElement>(`[data-block-id="${block}"][data-slot="docblocks/block-content"]`);
  if (inner === null) throw new Error(`the block ${block}'s inner is missing`);
  return inner;
}

/** Select the whole content of the element. */
function selectAllOf(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  if (selection === null) throw new Error("the selection is missing");
  selection.removeAllRanges();
  selection.addRange(range);
  // The DOM selection's mapping into the view (the copy payload's read).
  document.dispatchEvent(new Event("selectionchange"));
}

/** Dispatch a copy event with a recording clipboard; the payload's formats. */
function dispatchCopy(el: HTMLElement): { plain: string; html: string } {
  const written: Record<string, string> = {};
  const event = new Event("copy", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { setData: (type: string, data: string) => (written[type] = data) },
  });
  el.dispatchEvent(event);
  return { plain: written["text/plain"] ?? "", html: written["text/html"] ?? "" };
}

/** Dispatch a paste event whose clipboard holds the given formats. */
function dispatchPaste(el: HTMLElement, formats: Record<string, string>): void {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (format: string) => formats[format] ?? "" },
  });
  el.dispatchEvent(event);
}

/** Park the caret at the inner's start. */
function caretAtStart(inner: HTMLElement): void {
  const range = document.createRange();
  range.setStart(inner, 0);
  range.collapse(true);
  const selection = window.getSelection();
  if (selection === null) throw new Error("the selection is missing");
  selection.removeAllRanges();
  selection.addRange(range);
}

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

describe("the mention chip's clipboard payload", () => {
  it("the copy carries the target's identity over the chip's span", () => {
    const { block } = renderMentionDoc();
    const inner = innerOf(block);
    selectAllOf(inner);
    const payload = dispatchCopy(inner);
    // The plain flavor stands the `@label` form (the cross-app stand).
    expect(payload.plain).toBe("@ChipWord trailing");
    // The html carries the kind + the id — the round-trip's identity.
    expect(payload.html).toContain('data-mention="doc"');
    expect(payload.html).toContain('data-mention-id="d-42"');
  });

  it("the rich paste re-stands the mark over the mention's span", () => {
    const { doc, inner } = renderEmptyDoc();
    caretAtStart(inner);
    act(() => {
      dispatchPaste(inner, {
        "text/html": '<span data-mention="doc" data-mention-id="d-42">ChipWord</span> trailing',
        "text/plain": "@ChipWord trailing",
      });
    });
    const block = doc.getChildren(doc.meta.id)[0]!;
    expect(doc.getRuns(block)).toEqual([
      { text: "ChipWord", marks: { mention: { kind: "doc", id: "d-42" } } },
      { text: " trailing", marks: {} },
    ]);
    // The store-driven rebuild stands the chip (the rebuilt inner is the
    // current one's sibling — the read goes through the document).
    const chip = document.querySelector<HTMLElement>("[data-slot='docblocks/mention']");
    expect(chip?.getAttribute("data-mention-id")).toBe("d-42");
  });

  it("the chip's own DOM attributes stand the paste too (the `data-mention-kind` spelling)", () => {
    const { doc, inner } = renderEmptyDoc();
    caretAtStart(inner);
    act(() => {
      dispatchPaste(inner, {
        "text/html": '<span data-mention-kind="user" data-mention-id="u-7">Ann</span>',
      });
    });
    const block = doc.getChildren(doc.meta.id)[0]!;
    expect(doc.getRuns(block)).toEqual([{ text: "Ann", marks: { mention: { kind: "user", id: "u-7" } } }]);
  });

  it("a half-stated span degrades to its text (no id / an unknown kind)", () => {
    const { doc, inner } = renderEmptyDoc();
    caretAtStart(inner);
    act(() => {
      dispatchPaste(inner, {
        "text/html":
          '<span data-mention="doc">NoId</span><span data-mention="team" data-mention-id="t-1">Unknown</span>',
      });
    });
    const block = doc.getChildren(doc.meta.id)[0]!;
    expect(doc.getRuns(block)).toEqual([{ text: "NoIdUnknown", marks: {} }]);
  });
});

describe("the mention chip's copy → paste round-trip", () => {
  it("keeps the identity across two documents (the same kind + id, the label text)", () => {
    const source = renderMentionDoc();
    selectAllOf(innerOf(source.block));
    const payload = dispatchCopy(innerOf(source.block));
    expect(payload.html).toContain('data-mention-id="d-42"');
    cleanup();

    // The other document: the copied payload lands as a chip.
    const target = renderEmptyDoc();
    caretAtStart(target.inner);
    act(() => {
      dispatchPaste(target.inner, { "text/html": payload.html, "text/plain": payload.plain });
    });
    const block = target.doc.getChildren(target.doc.meta.id)[0]!;
    expect(target.doc.getRuns(block)).toEqual([
      { text: "ChipWord", marks: { mention: { kind: "doc", id: "d-42" } } },
      { text: " trailing", marks: {} },
    ]);
    expect(
      document.querySelector<HTMLElement>("[data-slot='docblocks/mention']")?.getAttribute("data-mention-id")
    ).toBe("d-42");
  });
});
