// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { caretOffsetIn } from "../src/editing/dom-offset";
import { EditorProvider } from "../src/editor-provider";
import { CHIP_SELECTOR, EDITOR_ROOT, renderMentionChip } from "./mention-harness";

const CREATED_AT = "2026-10-10T00:00:00.000Z";

describe("the chip's press (the cross drag's island guard)", () => {
  afterEach(cleanup);

  it("starts no caret session over the chip (no seat, no focus)", () => {
    // The chip is a non-editable island inside the text inner: the press
    // belongs to the chip's own interactions, so the editor's cross-drag
    // session must not start (its release seats the caret on the chip's
    // line and pulls the scroll port there).
    const { blockId } = renderMentionChip();
    const chip = document.querySelector<HTMLElement>(CHIP_SELECTOR)!;
    const inner = document.querySelector<HTMLElement>(
      `[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`
    )!;
    const pointer = { bubbles: true, cancelable: true, pointerType: "mouse", button: 0, pointerId: 7 };
    fireEvent.pointerDown(chip, { ...pointer, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { ...pointer, clientX: 12, clientY: 11 });
    // The session would have seated a DOM selection and focused the inner
    // over its release; neither stands.
    expect(window.getSelection()?.rangeCount ?? 0).toBe(0);
    expect(document.activeElement).not.toBe(inner);
  });

  it("suppresses the island press's mousedown default and plants no focus", () => {
    // The chip's own surface: the mousedown's default (the browser's
    // focus's move over the shared page editable + the scroll's pull to
    // the press's point) stands suppressed, and no focus stands planted
    // over the press — the island owns it (its own click's handlers run
    // over the press's point; a planted focus would scroll the port over
    // the press and steal the click from the island's handlers).
    renderMentionChip();
    const chip = document.querySelector<HTMLElement>(CHIP_SELECTOR)!;
    const root = document.querySelector<HTMLElement>(EDITOR_ROOT)!;
    const page = document.querySelector<HTMLElement>('[data-slot="docblocks/page"]')!;

    const event = new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true });
    act(() => {
      chip.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(root);
    expect(document.activeElement).not.toBe(page);
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the default over the island's own editable (the cell's inner)", () => {
    // The self-contained editable inside the island (the table's cell's
    // inner): the native editing's default stands (the caret's seat, the
    // word/line's select over it) — the guard's suppression stands no
    // stand over it.
    const doc = createDoc({ id: "doc-3", createdAt: CREATED_AT });
    const tableId = doc.insertBlock("table", { cols: 2 });
    const rowId = doc.insertBlock("table-row", undefined, { parent: tableId });
    const cellId = doc.insertBlock("table-cell", undefined, { parent: rowId });
    doc.insertBlock("table-cell", undefined, { parent: rowId });
    doc.insertText(cellId, 0, "cell");
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    const inner = document.querySelector<HTMLElement>(
      `td[data-block-id="${cellId}"] [data-slot="docblocks/block-content"]`
    );
    expect(inner, "the cell's own content layer should render").not.toBeNull();
    // The island's boundary stands over the cell (the scroll's chrome).
    expect(inner!.closest('[contenteditable="false"]')).not.toBeNull();

    const event = new MouseEvent("mousedown", { button: 0, bubbles: true, cancelable: true });
    act(() => {
      inner!.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("the chip's click (the caret's side)", () => {
  afterEach(cleanup);

  /** The chip with a measured box (jsdom's rect is zero) and the inner,
   *  focused with a caret at the text's start (the live caret's stand — the
   *  seat over the chip's slot as the caret's move). */
  function chipWithBox(): { chip: HTMLElement; inner: HTMLElement } {
    const { blockId } = renderMentionChip();
    const chip = document.querySelector<HTMLElement>(CHIP_SELECTOR)!;
    const inner = document.querySelector<HTMLElement>(
      `[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`
    )!;
    act(() => {
      inner.focus();
      const range = document.createRange();
      range.setStart(inner, 0);
      range.collapse(true);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    chip.getBoundingClientRect = () => ({
      left: 0,
      right: 100,
      width: 100,
      top: 0,
      bottom: 20,
      height: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    return { chip, inner };
  }

  /** The caret's flat offset of the block's inner (null when no caret). */
  function caretFlat(inner: HTMLElement): number | null {
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0) return null;
    return caretOffsetIn(inner, selection.anchorNode, selection.anchorOffset);
  }

  it("the right half seats the caret after the chip (the end of the word)", () => {
    const { chip, inner } = chipWithBox();
    // "Hello Jane": the mention covers "Jane" (offsets 6..10).
    act(() => {
      chip.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 80, clientY: 5, bubbles: true }));
      chip.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: 80, clientY: 5, bubbles: true }));
    });
    expect(caretFlat(inner)).toBe(10);
  });

  it("the left half seats the caret before the chip", () => {
    const { chip, inner } = chipWithBox();
    act(() => {
      chip.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 20, clientY: 5, bubbles: true }));
      chip.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: 20, clientY: 5, bubbles: true }));
    });
    expect(caretFlat(inner)).toBe(6);
  });

  it("the first click from outside seats the caret over the chip (the focus's entry's stand)", () => {
    const { blockId } = renderMentionChip();
    const chip = document.querySelector<HTMLElement>(CHIP_SELECTOR)!;
    const inner = document.querySelector<HTMLElement>(
      `[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`
    )!;
    chip.getBoundingClientRect = () => ({
      left: 0,
      right: 100,
      width: 100,
      top: 0,
      bottom: 20,
      height: 20,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      window.getSelection()?.removeAllRanges();
    });
    expect(document.activeElement).toBe(document.body);
    act(() => {
      chip.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 80, clientY: 5, bubbles: true }));
      chip.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: 80, clientY: 5, bubbles: true }));
    });
    // The first click's focus's entry (the plain text's click's parity): the
    // editable host takes the focus and the caret seats over the chip's slot
    // (the right half — after the chip, "Hello Jane"'s offset 10).
    const host = document.activeElement;
    expect(host instanceof HTMLElement && host.getAttribute("contenteditable")).toBe("true");
    expect(caretFlat(inner)).toBe(10);
  });

  it("leaves a drag's range untouched (the selection's own gesture)", () => {
    const { chip, inner } = chipWithBox();
    // The drag's range over the whole block (the press moved).
    const range = document.createRange();
    range.selectNodeContents(inner);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    act(() => {
      chip.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 80, clientY: 5, bubbles: true }));
      chip.dispatchEvent(new MouseEvent("mouseup", { button: 0, clientX: 140, clientY: 30, bubbles: true }));
    });
    expect(selection.isCollapsed).toBe(false);
    // The seat's zero-width character (the block-boundary stand) stands
    // stripped over the logical's stand — the range's own text.
    expect(selection.toString().replace(/\u200B/g, "")).toBe("Hello Jane");
  });
});
