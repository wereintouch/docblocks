// @vitest-environment jsdom
// The letter shortcuts read the PHYSICAL key (the `code`), not the layout's
// character: over a non-US layout the same key stands another letter, and the
// character comparison never matched the shortcut. Each test fires the
// layout's own `key` with the US physical `code`.
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { BlockId } from "docblocks-core";

import { caretAtFlat, fireSelectionChange, innerOf, key, rangeAtFlat, renderDoc, wrapperOf } from "./keyboard.helpers";

describe("the letter shortcuts over a non-US layout", () => {
  it('mod+z undoes over the physical key (the Cyrillic `key: "я"` over `KeyZ`)', () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "ab");
    });
    act(() => {
      doc.insertText(p, 2, "cd");
    });
    expect(doc.getTextLength(p)).toBe(4);
    caretAtFlat(p, 4);
    expect(key(wrapperOf(p), { key: "я", code: "KeyZ", ctrlKey: true })).toBe(false);
    expect(doc.getTextLength(p)).toBe(2);
    // The redo's stand: the shifted key and the Y key.
    expect(key(wrapperOf(p), { key: "Я", code: "KeyZ", ctrlKey: true, shiftKey: true })).toBe(false);
    expect(doc.getTextLength(p)).toBe(4);
    expect(key(wrapperOf(p), { key: "я", code: "KeyZ", ctrlKey: true })).toBe(false);
    expect(key(wrapperOf(p), { key: "н", code: "KeyY", ctrlKey: true })).toBe(false);
    expect(doc.getTextLength(p)).toBe(4);
  });

  it('mod+a selects the document over the physical key (the `key: "ф"` over `KeyA`)', () => {
    let p1: BlockId = "";
    let p2: BlockId = "";
    renderDoc((d) => {
      p1 = d.insertBlock("paragraph");
      d.insertText(p1, 0, "first");
      p2 = d.insertBlock("paragraph");
      d.insertText(p2, 0, "second");
    });
    caretAtFlat(p1, 2);
    expect(key(wrapperOf(p1), { key: "ф", code: "KeyA", ctrlKey: true })).toBe(false);
    const selection = window.getSelection()!;
    expect(selection.isCollapsed).toBe(false);
    expect(innerOf(p1).contains(selection.anchorNode)).toBe(true);
    expect(innerOf(p2).contains(selection.focusNode)).toBe(true);
    fireSelectionChange();
  });

  it('mod+b bolds over the physical key (the `key: "и"` over `KeyB`)', () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "hello");
    });
    rangeAtFlat(p, 1, 4);
    expect(key(wrapperOf(p), { key: "и", code: "KeyB", ctrlKey: true })).toBe(false);
    expect(doc.getRuns(p)).toEqual([
      { text: "h", marks: {} },
      { text: "ell", marks: { bold: true } },
      { text: "o", marks: {} },
    ]);
  });

  it("an AltGr letter stands no shortcut (the character's input, not the editor's key)", () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "hello");
    });
    rangeAtFlat(p, 1, 4);
    // The AltGr letter of the layouts that stand it: Ctrl+Alt+<key>.
    expect(key(wrapperOf(p), { key: "b", code: "KeyB", ctrlKey: true, altKey: true })).toBe(true);
    expect(doc.getRuns(p)).toEqual([{ text: "hello", marks: {} }]);
  });
});
