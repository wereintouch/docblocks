// @vitest-environment jsdom
/**
 * The caret block's own tail (the suffix) after a paste: the tail keeps its
 * run structure — the marks over it stand — in both paste branches (the
 * plain-text markdown materialization and the rich html one). The paste at
 * the end of the line (no suffix) and the undo step pin the same contract.
 */
import { describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";
import type { BlockId, Doc, MarkSet } from "docblocks-core";

import { applyMdPaste, applyRichPaste } from "../src/editing/clipboard";

const CREATED_AT = "2026-10-16T00:00:00.000Z";

/** A fresh doc with one paragraph holding the given runs (the paste seat). */
function seatWith(runs: { text: string; marks?: MarkSet }[]): { doc: Doc; seat: BlockId } {
  const doc = createDoc({ id: "doc-clip-suffix", createdAt: CREATED_AT });
  const seat = doc.insertBlock("paragraph");
  let offset = 0;
  for (const run of runs) {
    doc.insertText(seat, offset, run.text, run.marks);
    offset += run.text.length;
  }
  return { doc, seat };
}

const LINK = { link: { href: "https://example.com/page" } };

describe("the paste into the middle of the line: the suffix keeps its marks", () => {
  it("the plain-text paste keeps the bold tail", () => {
    const { doc, seat } = seatWith([{ text: "ab" }, { text: "cd", marks: { bold: true } }]);
    applyMdPaste(doc, seat, 1, 1, "XY");
    expect(doc.getRuns(seat)).toEqual([
      { text: "aXYb", marks: {} },
      { text: "cd", marks: { bold: true } },
    ]);
  });

  it("the plain-text paste keeps the linked tail", () => {
    const { doc, seat } = seatWith([{ text: "see " }, { text: "site", marks: LINK }, { text: " end" }]);
    applyMdPaste(doc, seat, 4, 4, "my");
    expect(doc.getRuns(seat)).toEqual([
      { text: "see my", marks: {} },
      { text: "site", marks: LINK },
      { text: " end", marks: {} },
    ]);
  });

  it("the rich html paste keeps the marks of the tail", () => {
    const { doc, seat } = seatWith([{ text: "see " }, { text: "site", marks: LINK }]);
    applyRichPaste(doc, seat, 4, 4, "<b>bold</b>");
    expect(doc.getRuns(seat)).toEqual([
      { text: "see ", marks: {} },
      { text: "bold", marks: { bold: true } },
      { text: "site", marks: LINK },
    ]);
  });

  it("the selection's replace keeps the marks of the tail after it", () => {
    const { doc, seat } = seatWith([
      { text: "one " },
      { text: "two", marks: { italic: true } },
      { text: "three", marks: LINK },
    ]);
    applyMdPaste(doc, seat, 4, 7, "2");
    expect(doc.getRuns(seat)).toEqual([
      { text: "one 2", marks: {} },
      { text: "three", marks: LINK },
    ]);
  });

  it("the multi-block paste keeps the tail's marks over the last pasted paragraph", () => {
    const { doc, seat } = seatWith([{ text: "a" }, { text: "bc", marks: { bold: true } }]);
    applyMdPaste(doc, seat, 1, 1, "one\n\ntwo");
    const ids = doc.getChildren(doc.meta.id);
    expect(ids.length).toBe(2);
    expect(doc.getRuns(ids[0]!)).toEqual([{ text: "aone", marks: {} }]);
    expect(doc.getRuns(ids[1]!)).toEqual([
      { text: "two", marks: {} },
      { text: "bc", marks: { bold: true } },
    ]);
  });

  it("the tail lands as its own paragraph when the paste ends with a non-text block", () => {
    const { doc, seat } = seatWith([{ text: "a" }, { text: "bc", marks: LINK }]);
    const landing = applyMdPaste(doc, seat, 1, 1, "one\n\n---");
    const ids = doc.getChildren(doc.meta.id);
    expect(ids.map((id) => doc.getBlock(id)!.type)).toEqual(["paragraph", "divider", "paragraph"]);
    expect(doc.getRuns(seat)).toEqual([{ text: "aone", marks: {} }]);
    expect(doc.getRuns(ids[2]!)).toEqual([{ text: "bc", marks: LINK }]);
    expect(landing).toEqual({ blockId: ids[2], offset: 0 });
  });
});

describe("the paste at the end of the line (no suffix)", () => {
  it("reuses the next text block after a table without creating an empty paragraph", () => {
    const { doc, seat } = seatWith([{ text: "start" }]);
    const next = doc.insertBlock("paragraph");
    doc.insertText(next, 0, "neighbor");
    const landing = applyRichPaste(doc, seat, 5, 5, "<table><tr><td>A</td></tr></table>");
    expect(landing).toEqual({ blockId: next, offset: 0 });
    expect(doc.getChildren(doc.meta.id).map((id) => doc.getBlock(id)?.type)).toEqual([
      "paragraph",
      "table",
      "paragraph",
    ]);
    expect(doc.getText(next)).toBe("neighbor");
    doc.undo();
    expect(doc.getChildren(doc.meta.id)).toEqual([seat, next]);
  });

  it("the marks of the caret block's content stand untouched", () => {
    const { doc, seat } = seatWith([{ text: "ab", marks: { bold: true } }]);
    applyMdPaste(doc, seat, 2, 2, "cd");
    expect(doc.getRuns(seat)).toEqual([
      { text: "ab", marks: { bold: true } },
      { text: "cd", marks: {} },
    ]);
  });
});

describe("the paste's undo step", () => {
  it("undo restores the line exactly (one undo step over the whole paste)", () => {
    const { doc, seat } = seatWith([{ text: "see " }, { text: "site", marks: LINK }, { text: " end" }]);
    applyMdPaste(doc, seat, 4, 4, "one\n\ntwo");
    doc.undo();
    expect(doc.getChildren(doc.meta.id)).toEqual([seat]);
    expect(doc.getRuns(seat)).toEqual([
      { text: "see ", marks: {} },
      { text: "site", marks: LINK },
      { text: " end", marks: {} },
    ]);
  });
});
