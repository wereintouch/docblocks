// @vitest-environment jsdom
/**
 * The mention chip's atomic stand over the flat-offset mapping: the chip is
 * a contenteditable=false island — the caret cannot stand inside the chip's
 * text, and a flat offset over the chip snaps to the nearest boundary (the
 * element slot before / after the chip in its own parent). The read path
 * (the caretOffsetIn's walk) counts the chip's text over the preceding
 * children, so the offset's domain is unchanged.
 */
import { describe, expect, it } from "vitest";

import { caretOffsetIn, locatePosition, logicalTextOf } from "../src/editing/dom-offset";
import { textLengthOf } from "../src/editing/dom-offset-nodes";

function chipOf(label: string): HTMLElement {
  const chip = document.createElement("span");
  chip.setAttribute("data-slot", "docblocks/mention");
  chip.setAttribute("contenteditable", "false");
  chip.textContent = label;
  return chip;
}

/** The block-boundary's zero-width caret seat (the renderer's stand over
 * a first / last mention run). */
function seatOf(): HTMLElement {
  const seat = document.createElement("span");
  seat.setAttribute("data-slot", "docblocks/mention-seat");
  seat.textContent = "\u200B";
  return seat;
}

function containerOf(...children: Array<string | HTMLElement>): HTMLElement {
  const root = document.createElement("div");
  root.setAttribute("contenteditable", "true");
  for (const child of children) {
    if (typeof child === "string") root.appendChild(document.createTextNode(child));
    else root.appendChild(child);
  }
  document.body.appendChild(root);
  return root;
}

describe("the mention chip's atomic stand (the flat offset's mapping)", () => {
  it("a seat over the chip snaps to the nearest boundary (the chip's text is no seatable ground)", () => {
    // "ab" [0,2) + the chip "cd" [2,4) + "ef" [4,6).
    const root = containerOf("ab", chipOf("cd"), "ef");
    const at = (flatOffset: number) => locatePosition(root, flatOffset);

    // Over the preceding text: the text node's seat (unchanged).
    expect(at(1)).toEqual({ node: root.firstChild, offset: 1 });
    // The chip's start boundary: the end of the preceding text.
    expect(at(2)).toEqual({ node: root.firstChild, offset: 2 });
    // Strictly inside the chip: the nearer boundary (the adjacent text's
    // edge — never the chip's text).
    expect(at(3)).toEqual({ node: root.firstChild, offset: 2 });
    // The chip's end boundary (the pick's seat — the following text's
    // start: the island's adjacent text node, the engines' native path).
    expect(at(4)).toEqual({ node: root.childNodes[2], offset: 0 });
    // Over the following text: the text node's seat (unchanged).
    const ef = root.childNodes[2];
    expect(at(5)).toEqual({ node: ef, offset: 1 });

    // The read-back's domain: the element slots count the chip's text.
    expect(caretOffsetIn(root, root, 1)).toBe(2);
    expect(caretOffsetIn(root, root, 2)).toBe(4);
    root.remove();
  });

  it("a text that leads with the chip stands the slot before it over offset 0 (no text precedes the chip)", () => {
    // The chip "cd" [0,2) + "ef" [2,4).
    const root = containerOf(chipOf("cd"), "ef");
    const start = locatePosition(root, 0);
    expect(start.node).toBe(root);
    expect((start as { offset: number }).offset).toBe(0);
    expect(caretOffsetIn(root, root, 0)).toBe(0);
    // The chip's end stands the following text's start (the adjacent
    // text node — not the island's element slot).
    expect(locatePosition(root, 2)).toEqual({ node: root.childNodes[1], offset: 0 });
    root.remove();
  });

  it("stands the island's element slot when no text stands on the boundary's side", () => {
    // "ab" [0,2) + the chip "cd" [2,4): nothing follows the chip.
    const root = containerOf("ab", chipOf("cd"));
    const end = locatePosition(root, 4);
    expect(end.node).toBe(root);
    expect((end as { offset: number }).offset).toBe(2);
    expect(caretOffsetIn(root, root, 2)).toBe(4);
    root.remove();
  });

  it("two chips in a row stand the slots between them", () => {
    // The chip "ab" [0,2) + the chip "cd" [2,4) + "ef" [4,6).
    const root = containerOf(chipOf("ab"), chipOf("cd"), "ef");
    // The first chip's end (the second's start): the slot between them.
    const between = locatePosition(root, 2);
    expect(between.node).toBe(root);
    expect((between as { offset: number }).offset).toBe(1);
    expect(caretOffsetIn(root, root, 1)).toBe(2);
    root.remove();
  });
});

describe("the mention chip's block-boundary seat (the zero-width stand)", () => {
  // The renderer's stand over a block-boundary mention: a leading seat
  // when the first run is a mention, a trailing seat when the last is
  // (a single chip stands both).
  it("the seat stands no logical character (the length's + the logical text's stand)", () => {
    const root = containerOf(seatOf(), chipOf("cd"), seatOf());
    expect(textLengthOf(root)).toBe(2);
    expect(logicalTextOf(root)).toBe("cd");
    root.remove();
  });

  it("a flat offset at a chip's boundary stands the adjacent seat's text (the read-back's parity)", () => {
    const root = containerOf(seatOf(), chipOf("cd"), seatOf());
    const leadingSeat = (root.firstChild as HTMLElement).firstChild as Text;
    const trailingSeat = (root.lastChild as HTMLElement).firstChild as Text;

    // The block's start (the leading seat's text — never the element's
    // slot, the engines' zero-rect stand).
    const start = locatePosition(root, 0);
    expect(start.node).toBe(leadingSeat);
    expect(caretOffsetIn(root, leadingSeat, 0)).toBe(0);

    // The chip's start boundary: the leading seat's end (the seat's
    // zero-width character stands no offset of its own — the read-back's
    // parity over both of the seat's text's offsets).
    expect(locatePosition(root, 2).node).toBe(trailingSeat);
    expect(caretOffsetIn(root, trailingSeat, 0)).toBe(2);
    expect(caretOffsetIn(root, trailingSeat, 1)).toBe(2);
    root.remove();
  });

  it("the user's text over the seat stands its logical (the input's transient)", () => {
    const root = containerOf(chipOf("cd"), seatOf());
    const seatText = (root.lastChild as HTMLElement).firstChild as Text;
    seatText.nodeValue = "\u200BXy";
    expect(logicalTextOf(root)).toBe("cdXy");
    expect(textLengthOf(root)).toBe(4);
    // The flat offsets over the seat map over the zero-width character's
    // stripped's index (the seat's text's start over the chip's boundary's
    // stand — the zero-width character is visually transparent).
    expect(locatePosition(root, 2)).toEqual({ node: seatText, offset: 0 });
    expect(locatePosition(root, 4)).toEqual({ node: seatText, offset: 3 });
    expect(caretOffsetIn(root, seatText, 1)).toBe(2);
    expect(caretOffsetIn(root, seatText, 3)).toBe(4);
    root.remove();
  });
});
