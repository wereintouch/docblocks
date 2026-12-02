// @vitest-environment jsdom
/**
 * The mention chip's stored-text projection: the chip's visible label is the
 * consumer's live resolution over the target's id, while the run's text is
 * the insertion-time label. The logical reads (the input-diff's text, the
 * flat offset's mapping) must count the chip over its STORED text — the
 * `data-mention-text` projection the renderer stands on the island — so the
 * display label never feeds the data and the offset's domain equals the
 * store's text.
 */
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { act } from "react";

import type { TextRun } from "docblocks-core";

import { caretOffsetIn, locatePosition, logicalTextOf } from "../src/editing/dom-offset";
import { renderRunsInto } from "../src/text";
import { CHIP_SELECTOR, renderMentionChip } from "./mention-harness";

const LIVE_LABEL = "Ada Lovelace";
const RUN_TEXT = "Jane";
const RESOLVE_LABEL = (): string => LIVE_LABEL;

/** The minimal provider: the live label's resolution only (the picker's
 * catalog stays empty over this spec). */
const PROVIDER = {
  searchUsers: async (): Promise<never[]> => [],
  searchDocs: async (): Promise<never[]> => [],
  resolveLabel: RESOLVE_LABEL,
};

/** A hand-built chip island (the icon-less, non-rendered stand) with the
 * stored-text projection; `projected` null stands the absent attribute
 * (the legacy / consumer-built chip — the DOM text's fallback). */
function chipOf(visible: string, projected: string | null): HTMLElement {
  const chip = document.createElement("span");
  chip.setAttribute("data-slot", "docblocks/mention");
  chip.setAttribute("data-mention-kind", "user");
  chip.setAttribute("data-mention-id", "u1");
  chip.setAttribute("contenteditable", "false");
  if (projected !== null) chip.setAttribute("data-mention-text", projected);
  chip.appendChild(document.createTextNode(visible));
  return chip;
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

describe("the chip's stored-text projection (the logical text's source)", () => {
  afterEach(cleanup);

  it("renderRunsInto stands the stored text over the projection (the live label stays the display)", () => {
    const root = containerOf();
    renderRunsInto(
      [
        { text: "Hello ", marks: {} },
        { text: RUN_TEXT, marks: { mention: { kind: "user", id: "u1" } } },
      ],
      root,
      RESOLVE_LABEL
    );
    const chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip).not.toBeNull();
    // The display stands the live resolution; the projection carries the
    // stored run text.
    expect(chip!.textContent).toBe(LIVE_LABEL);
    expect(chip!.getAttribute("data-mention-text")).toBe(RUN_TEXT);
    // The logical text is the STORED space (the label never leaks in).
    expect(logicalTextOf(root)).toBe("Hello " + RUN_TEXT);
    root.remove();
  });

  it("the flat offset's mapping counts the chip over the stored length (the divergent label's stand)", () => {
    // "ab" [0,2) + the chip (the display's 12 chars stand the stored's 4)
    // [2,6) + "ef" [6,8).
    const root = containerOf("ab", chipOf(LIVE_LABEL, RUN_TEXT), "ef");
    const text = root.childNodes[2] as Text;

    expect(logicalTextOf(root)).toBe("ab" + RUN_TEXT + "ef");
    // The read-back's domain: the element slot counts the stored length.
    expect(caretOffsetIn(root, root, 1)).toBe(2);
    expect(caretOffsetIn(root, root, 2)).toBe(6);
    // The chip's end boundary: the following text's start (the stored
    // space's offset 6 — not the display's 14).
    expect(locatePosition(root, 6)).toEqual({ node: text, offset: 0 });
    // Strictly inside the chip's stored range: the nearer boundary (the
    // half stands over the stored length, not the display's).
    expect(locatePosition(root, 3)).toEqual({ node: root.firstChild, offset: 2 });
    expect(locatePosition(root, 4)).toEqual({ node: root.firstChild, offset: 2 });
    expect(locatePosition(root, 5)).toEqual({ node: text, offset: 0 });
    // The round-trip: a seat over the chip's end reads back at 6.
    const seat = locatePosition(root, 6);
    expect(caretOffsetIn(root, seat.node, seat.offset)).toBe(6);
    // An endpoint the browser seats inside the island's display label
    // reads back at the nearest stored boundary (never out of the store's
    // text).
    const chipText = root.querySelector("[data-slot='docblocks/mention']")!.firstChild as Text;
    expect(caretOffsetIn(root, chipText, 9)).toBe(6);
    expect(caretOffsetIn(root, chipText, 2)).toBe(2);
    root.remove();
  });

  it("a chip without the projection stands the DOM text (the legacy / consumer-built island)", () => {
    const root = containerOf("ab", chipOf(LIVE_LABEL, null), "ef");
    expect(logicalTextOf(root)).toBe("ab" + LIVE_LABEL + "ef");
    expect(caretOffsetIn(root, root, 2)).toBe(2 + LIVE_LABEL.length);
    root.remove();
  });

  it("the input over the chip commits over the stored text (the label never rewrites the run)", () => {
    // The repro's stand: the run's text stands the insertion-time label,
    // the display stands the renamed one. A type after the chip commits the
    // typed letters only — the run keeps its text and the mark stands.
    const { doc, blockId } = renderMentionChip({ provider: PROVIDER });
    const inner = document.querySelector<HTMLElement>(
      `[data-block-id="${blockId}"][data-slot="docblocks/block-content"]`
    )!;
    const chip = inner.querySelector<HTMLElement>(CHIP_SELECTOR)!;
    expect(chip.textContent).toBe(LIVE_LABEL);
    expect(doc.getText(blockId)).toBe("Hello " + RUN_TEXT);

    // The browser's stand over a type before the chip: the typed text node
    // stands before the island (the island's text node keeps the display).
    // The store's re-sync re-renders the DOM after the commit, so the chip
    // is re-queried over every input.
    act(() => {
      const island = inner.querySelector<HTMLElement>(CHIP_SELECTOR)!;
      island.before(document.createTextNode("Y"));
      fireEvent.input(inner);
    });
    expect(doc.getText(blockId)).toBe("Hello Y" + RUN_TEXT);

    // A type after the chip commits the typed letters only — the run keeps
    // its text and the mark stands.
    act(() => {
      const island = inner.querySelector<HTMLElement>(CHIP_SELECTOR)!;
      island.after(document.createTextNode("X"));
      fireEvent.input(inner);
    });
    expect(doc.getText(blockId)).toBe("Hello Y" + RUN_TEXT + "X");
    // The mark stands (the run's text was not replaced by the label).
    const runs = doc.getRuns(blockId) ?? [];
    expect(runs.some((run) => run.marks.mention !== undefined && run.text === RUN_TEXT)).toBe(true);
    // The display stands the live label over the commits.
    expect(inner.querySelector<HTMLElement>(CHIP_SELECTOR)?.textContent).toBe(LIVE_LABEL);

    // The undo's round-trip: the stored text restores, the label's stand
    // unchanged.
    act(() => {
      doc.undo();
    });
    expect(doc.getText(blockId)).toBe("Hello Y" + RUN_TEXT);
  });

  it("a block-boundary mention stands the zero-width caret seat (the first / the last run's stand)", () => {
    const root = containerOf();
    const seats = () => root.querySelectorAll(`[data-slot="docblocks/mention-seat"]`);
    const mentionRun: TextRun = { text: RUN_TEXT, marks: { mention: { kind: "user", id: "u1" } } };

    // A chip-only block: the seats over both boundaries (the engines'
    // zero-rect stand over the chip's edges).
    renderRunsInto([mentionRun], root);
    expect(seats().length).toBe(2);
    // The seat's zero-width stand: the logical text stands the stored run
    // only (the seat carries no character).
    expect(logicalTextOf(root)).toBe(RUN_TEXT);

    // A leading chip + a following text: the leading seat only.
    root.replaceChildren();
    renderRunsInto([mentionRun, { text: " and more", marks: {} }], root);
    expect(seats().length).toBe(1);
    expect(root.firstElementChild?.getAttribute("data-slot")).toBe("docblocks/mention-seat");

    // A trailing chip: the trailing seat only.
    root.replaceChildren();
    renderRunsInto([{ text: "Hello ", marks: {} }, mentionRun], root);
    expect(seats().length).toBe(1);
    expect(root.lastElementChild?.getAttribute("data-slot")).toBe("docblocks/mention-seat");

    // A chip in the middle of the text: no seat (the adjacent text stands
    // its own caret's ground).
    root.replaceChildren();
    renderRunsInto([{ text: "a ", marks: {} }, mentionRun, { text: " b", marks: {} }], root);
    expect(seats().length).toBe(0);
    root.remove();
  });
});

describe("the chip's display label (the user-set title's stand)", () => {
  afterEach(cleanup);

  it("the title stands over the consumer's live resolution (the override's stand), the stored text untouched", () => {
    const root = containerOf();
    renderRunsInto(
      [
        { text: "Hello ", marks: {} },
        { text: RUN_TEXT, marks: { mention: { kind: "doc", id: "d1", title: "My Page" } } },
      ],
      root,
      RESOLVE_LABEL
    );
    const chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip).not.toBeNull();
    // The display stands the user-set title (the override over the live
    // label), the stamp carries it, the stored-text projection stands the
    // run's text (the logical text's source — the title never feeds it).
    expect(chip!.textContent).toBe("My Page");
    expect(chip!.getAttribute("data-mention-title")).toBe("My Page");
    expect(chip!.getAttribute("data-mention-text")).toBe(RUN_TEXT);
    expect(logicalTextOf(root)).toBe("Hello " + RUN_TEXT);
    root.remove();
  });

  it("the title's absence stands the default's display (the live label, the attribute's absence)", () => {
    const root = containerOf();
    renderRunsInto([{ text: RUN_TEXT, marks: { mention: { kind: "doc", id: "d1" } } }], root, RESOLVE_LABEL);
    const chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip!.textContent).toBe(LIVE_LABEL);
    expect(chip!.hasAttribute("data-mention-title")).toBe(false);
    root.remove();
  });

  it("the fallback chain: the title over the live label, the legacy snapshot over the run's text", () => {
    const root = containerOf();
    // The legacy label's stand: the live resolution over it (the legacy
    // snapshot stays ignored over the lenient read).
    renderRunsInto(
      [{ text: RUN_TEXT, marks: { mention: { kind: "user", id: "u1", label: "Legacy" } } }],
      root,
      RESOLVE_LABEL
    );
    let chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip!.textContent).toBe(LIVE_LABEL);

    // The no-resolution's stand: the legacy label over the run's text.
    root.replaceChildren();
    renderRunsInto([{ text: RUN_TEXT, marks: { mention: { kind: "user", id: "u1", label: "Legacy" } } }], root);
    chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip!.textContent).toBe("Legacy");

    // The title stands over the legacy snapshot too (the override's
    // stand is the first priority).
    root.replaceChildren();
    renderRunsInto(
      [{ text: RUN_TEXT, marks: { mention: { kind: "user", id: "u1", label: "Legacy", title: "New Title" } } }],
      root,
      RESOLVE_LABEL
    );
    chip = root.querySelector<HTMLElement>(CHIP_SELECTOR);
    expect(chip!.textContent).toBe("New Title");
    root.remove();
  });
});
