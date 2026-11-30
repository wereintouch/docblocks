// @vitest-environment jsdom
/**
 * The link popover's close over the editor: the input's focus takes the
 * DOM selection with it (the browser collapses it to the input), so the
 * close re-seats the DOM selection from the view — the reader's highlight
 * stands after the Escape and the copy keeps the selected text.
 */
import { describe, expect, it } from "vitest";

import { act } from "react";

import type { BlockId } from "docblocks-core";

import { fireSelectionChange, innerOf, key, rangeAtFlat, renderDoc, wrapperOf } from "./keyboard.helpers";

const TEXT = "go to world now";
const FROM = 6;
const TO = 11;

const popover = () => document.querySelector('[data-slot="docblocks/link-popover"]');

/** The doc with the linked word ("world") selected over the DOM. */
function setup(): BlockId {
  let blockId: BlockId = "";
  renderDoc((doc) => {
    blockId = doc.insertBlock("paragraph");
    doc.insertText(blockId, 0, TEXT);
    doc.setMark(blockId, FROM, TO, { type: "link", href: "https://example.org" });
  });
  rangeAtFlat(blockId, FROM, TO);
  fireSelectionChange();
  return blockId;
}

/** Open the popover over the selection (the mod+k's gesture). */
function open(blockId: BlockId): void {
  key(wrapperOf(blockId), { key: "k", ctrlKey: true });
  expect(popover(), "the popover should stand over the mod+k").not.toBeNull();
  // The input's focus takes the DOM selection (the browser's stand).
  window.getSelection()?.removeAllRanges();
  expect(window.getSelection()?.toString()).toBe("");
}

describe("the link popover's close over the editor", () => {
  it("the Escape restores the DOM selection over the linked word", () => {
    const blockId = setup();
    open(blockId);

    act(() => {
      innerOf(blockId); // the block stands (the seat's target)
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(popover(), "the Escape closes the popover").toBeNull();
    const selection = window.getSelection();
    expect(selection?.toString(), "the highlight stands after the close").toBe("world");
    expect(selection?.isCollapsed).toBe(false);
  });

  it("the caret's open and close keep the caret's place", () => {
    let blockId: BlockId = "";
    renderDoc((doc) => {
      blockId = doc.insertBlock("paragraph");
      doc.insertText(blockId, 0, TEXT);
    });
    rangeAtFlat(blockId, FROM, FROM);
    fireSelectionChange();
    open(blockId);

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(popover()).toBeNull();
    const selection = window.getSelection();
    expect(selection?.isCollapsed, "the caret stands collapsed").toBe(true);
    expect(selection?.toString()).toBe("");
  });
});
