// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { BlockId } from "docblocks-core";

import { blockCount, caretAtFlat, flushFrames, innerOf, key, renderDoc, wrapperOf } from "./block-editing.helpers";

describe("Enter: block split", () => {
  it("splits a paragraph mid-text and the tail keeps its mark", async () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "helloworld");
      d.setMark(p, 5, 10, { type: "bold" });
    });
    const before = blockCount(doc);
    const rootId = doc.meta.id;

    caretAtFlat(p, 5);
    key(wrapperOf(p), "Enter");

    const ids = doc.getChildren(rootId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(p);
    const tailId = ids[1]!;
    expect(doc.getText(p)).toBe("hello");
    expect(doc.getText(tailId)).toBe("world");
    expect(doc.getRuns(tailId)).toEqual([{ text: "world", marks: { bold: true } }]);

    // The store rebuilds the DOM: the tail block renders the bold run, and
    // the caret lands at its start (the gesture's DOM-only focus move).
    await flushFrames();
    expect(innerOf(tailId).querySelector("strong")?.textContent).toBe("world");
    const sel = window.getSelection()!;
    expect(innerOf(tailId).contains(sel.anchorNode)).toBe(true);
    expect(sel.anchorOffset).toBe(0);

    // One undo step restores the single block with the full text and mark.
    expect(doc.canUndo).toBe(true);
    act(() => {
      doc.undo();
    });
    expect(blockCount(doc)).toBe(before);
    expect(doc.getRuns(p)).toEqual([
      { text: "hello", marks: {} },
      { text: "world", marks: { bold: true } },
    ]);
    expect(innerOf(p).textContent).toBe("helloworld");
  });

  it("keeps the heading level when splitting", () => {
    let h: BlockId = "";
    const doc = renderDoc((d) => {
      h = d.insertBlock("heading", { level: 2 });
      d.insertText(h, 0, "ab");
    });

    caretAtFlat(h, 1);
    key(wrapperOf(h), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(2);
    const second = doc.toJSON().blocks[ids[1]!];
    expect(second).toMatchObject({ type: "heading", attrs: { level: 2 } });
    expect(doc.getText(ids[0]!)).toBe("a");
    expect(doc.getText(ids[1]!)).toBe("b");
  });

  it("Enter on the empty last line consumes the trailing soft break (no ghost line)", async () => {
    let li: BlockId = "";
    const doc = renderDoc((d) => {
      li = d.insertBlock("list-item", { list: "bullet" });
      d.insertText(li, 0, "abc\n");
    });
    const before = blockCount(doc);

    // The caret stands on the empty last line (after the trailing soft
    // break — the rendered line anchor carries no logical character).
    caretAtFlat(li, 4);
    key(wrapperOf(li), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(2);
    const tailId = ids[1]!;
    // The gesture consumes the trailing break (the exit parity over the
    // gesture family): the first block stands without the ghost line, the
    // new sibling is empty (same type and attrs).
    expect(doc.getText(li)).toBe("abc");
    expect(doc.getText(tailId)).toBe("");
    const tail = doc.getBlock(tailId);
    expect(tail?.type).toBe("list-item");

    // One undo step restores the single block with the soft break.
    act(() => {
      doc.undo();
    });
    expect(blockCount(doc)).toBe(before);
    expect(doc.getText(li)).toBe("abc\n");

    // The end of a NON-EMPTY line over a multi-line block stands the soft
    // break (the Shift+Enter parity — the soft break's stand over the
    // split):
    // the block stands one, the text after the caret moves to the new line.
    let p: BlockId = "";
    const doc2 = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "abc\ndef");
    });
    caretAtFlat(p, 3);
    key(wrapperOf(p), "Enter");
    expect(blockCount(doc2)).toBe(2); // the root + the single block (no split)
    expect(doc2.getText(p)).toBe("abc\n\ndef");
    await flushFrames();
    const sel2 = window.getSelection()!;
    expect(innerOf(p).contains(sel2.anchorNode)).toBe(true);
  });

  it("Enter at the start of an internal line is a soft break (the block stands one)", async () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "alpha\nbeta\ngamma");
    });
    const before = blockCount(doc);

    // The caret stands right after the first soft break (the start of
    // "beta"): the caret's line is non-empty, so the gesture is the soft
    // break (the line's materialization stands on the EMPTY line — the
    // repeat of the gesture over the new empty line).
    caretAtFlat(p, 6);
    key(wrapperOf(p), "Enter");

    expect(blockCount(doc)).toBe(before);
    expect(doc.getText(p)).toBe("alpha\n\nbeta\ngamma");
    await flushFrames();
    const sel = window.getSelection()!;
    expect(innerOf(p).contains(sel.anchorNode)).toBe(true);

    // One undo step restores the single multi-line block.
    act(() => {
      doc.undo();
    });
    expect(doc.getText(p)).toBe("alpha\nbeta\ngamma");
  });

  it("Enter on an empty internal line stands three blocks (the empty line takes the caret)", async () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "alpha\n\ngamma");
    });
    const before = blockCount(doc);

    // The caret stands on the empty middle line (between the two soft
    // breaks): the gesture materializes the line — the text before keeps
    // the block (the break consumed), the empty line takes the caret as a
    // block of its own, the text after moves to the next block (the break
    // consumed).
    caretAtFlat(p, 6);
    key(wrapperOf(p), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(p);
    const [middleId, tailId] = [ids[1]!, ids[2]!];
    expect(doc.getText(p)).toBe("alpha");
    expect(doc.getText(middleId)).toBe("");
    expect(doc.getText(tailId)).toBe("gamma");
    expect(doc.getBlock(middleId)?.type).toBe("paragraph");
    expect(doc.getBlock(tailId)?.type).toBe("paragraph");

    // The caret lands in the empty middle block.
    await flushFrames();
    const sel = window.getSelection()!;
    expect(innerOf(middleId).contains(sel.anchorNode)).toBe(true);
    expect(sel.anchorOffset).toBe(0);

    // One undo step restores the single block with the original text.
    expect(doc.canUndo).toBe(true);
    act(() => {
      doc.undo();
    });
    expect(blockCount(doc)).toBe(before);
    expect(doc.getText(p)).toBe("alpha\n\ngamma");
  });

  it("Enter on the empty first line stands two blocks (the empty caret block leads)", async () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "\nbeta");
    });
    const before = blockCount(doc);

    // The caret stands on the empty first line (the text leads with the
    // break): the "block before" is absent, so the original stands the
    // empty caret block and the tail keeps the block after.
    caretAtFlat(p, 0);
    key(wrapperOf(p), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(p);
    expect(doc.getText(p)).toBe("");
    expect(doc.getText(ids[1]!)).toBe("beta");

    await flushFrames();
    const sel = window.getSelection()!;
    expect(innerOf(p).contains(sel.anchorNode)).toBe(true);
    expect(sel.anchorOffset).toBe(0);

    act(() => {
      doc.undo();
    });
    expect(blockCount(doc)).toBe(before);
    expect(doc.getText(p)).toBe("\nbeta");
  });

  it("Enter on an empty line of a list-item keeps the list's type and indent over the split", async () => {
    let li: BlockId = "";
    const doc = renderDoc((d) => {
      const lead = d.insertBlock("paragraph");
      d.insertText(lead, 0, "lead");
      li = d.insertBlock("list-item", { list: "bullet", indent: 1 }, { after: lead });
      d.insertText(li, 0, "a\n\nb");
    });

    // The caret stands on the empty middle line (between the two soft
    // breaks — the offset 2 over "a\n\nb"): the gesture's siblings carry
    // the item's type and indent (the list stands contiguous).
    caretAtFlat(li, 2);
    key(wrapperOf(li), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(4); // the lead + the three items
    expect(doc.getText(li)).toBe("a");
    expect(doc.getText(ids[2]!)).toBe("");
    expect(doc.getText(ids[3]!)).toBe("b");
    for (const childId of ids.slice(1)) {
      const child = doc.getBlock(childId);
      expect(child?.type).toBe("list-item");
      if (child?.type !== "list-item") throw new Error("expected a list-item");
      expect(child.attrs.list).toBe("bullet");
      expect(child.attrs.indent).toBe(1);
    }
  });

  it("a checked task's split spawns an UNCHECKED sibling (the check is not inherited)", () => {
    let t: BlockId = "";
    const doc = renderDoc((d) => {
      t = d.insertBlock("list-item", { list: "task", checked: true });
      d.insertText(t, 0, "ab");
    });

    caretAtFlat(t, 2);
    key(wrapperOf(t), "Enter");

    const ids = doc.getChildren(doc.meta.id);
    expect(ids).toHaveLength(2);
    const next = doc.getBlock(ids[1]!);
    expect(next?.type).toBe("list-item");
    if (next?.type !== "list-item") throw new Error("expected a list-item sibling");
    expect(next.attrs.list).toBe("task");
    // The new item's check stands unset (a checked task's Enter must not
    // spawn a checked sibling — its placeholder would stand struck).
    expect(next.attrs.checked).toBeUndefined();
    // The source item keeps its checked state.
    const src = doc.getBlock(t);
    expect(src?.type).toBe("list-item");
    if (src?.type === "list-item") expect(src.attrs).toMatchObject({ list: "task", checked: true });
  });

  it("is a no-op over an in-block range selection", () => {
    let p: BlockId = "";
    const doc = renderDoc((d) => {
      p = d.insertBlock("paragraph");
      d.insertText(p, 0, "hello");
    });
    const before = blockCount(doc);
    const inner = innerOf(p);
    const textNode = inner.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 1);
    range.setEnd(textNode, 3);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);

    const prevented = key(wrapperOf(p), "Enter");

    expect(prevented).toBe(false); // the browser line split is still suppressed
    expect(blockCount(doc)).toBe(before);
    expect(doc.getText(p)).toBe("hello");
  });
});
