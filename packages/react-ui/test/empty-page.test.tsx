// @vitest-environment jsdom
// The empty page's input stand: a full-document empty page (the edit mode)
// stands a visible, focusable caret home while the root holds no blocks. The
// first gesture (the mousedown, the container-position's first input)
// materializes the first paragraph — a fresh id (the reserved `${docId}-tail`
// stays free for the trailing-paragraph guarantee) — and the stand unmounts
// over the real block. The arrival stands nothing (the untouched doc's
// no-version's stand); the read-only empty page stands no stand.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDoc } from "docblocks-core";
import type { BlockId } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { stubRangeRects } from "./page-surface.helpers";

type TestDoc = ReturnType<typeof createDoc>;

afterEach(cleanup);

function renderDoc(doc: TestDoc, options: { mode?: "edit" | "view" } = {}): void {
  render(
    <EditorProvider doc={doc} mode={options.mode ?? "edit"}>
      <Editor />
    </EditorProvider>
  );
}

function emptyDoc(): TestDoc {
  return createDoc({ id: "doc-1", createdAt: "2026-10-10T00:00:00.000Z" });
}

function standOf(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="docblocks/empty-page"]');
}

function rootChildren(doc: TestDoc): BlockId[] {
  return doc.getChildren(doc.meta.id);
}

describe("the empty page's input stand", () => {
  it("stands the visible stand over the empty page (the full doc's edit mode)", () => {
    const doc = renderDocStands(emptyDoc());
    const stand = standOf();
    expect(stand, "the stand should be rendered").not.toBeNull();
    expect(stand!.closest("[contenteditable]")?.getAttribute("data-slot")).toBe("docblocks/page");
    expect(stand!.getAttribute("data-placeholder")).toBe("Type '/' for commands");
    // The page holds no blocks (the stand stands, no row).
    expect(rootChildren(doc)).toHaveLength(0);
    expect(document.querySelectorAll('[data-slot="docblocks/row"]').length).toBe(0);
  });

  it("stands no stand over the read-only empty page (the view mode)", () => {
    renderDoc(emptyDoc(), { mode: "view" });
    expect(standOf(), "the read-only page stands no editable stand").toBeNull();
    fireEvent.mouseDown(document.querySelector('[data-slot="docblocks/page"]')!);
    expect(document.querySelector('[data-slot="docblocks/row"]')).toBeNull();
  });

  it("only activates on a primary press on the editable backdrop, not its controls", () => {
    const doc = renderDocStands(emptyDoc());
    const editor = standOf()!.closest<HTMLElement>('[data-slot="docblocks/editor"]')!;
    const control = editor.appendChild(document.createElement("button"));
    const press = (el: HTMLElement, button = 0) => {
      act(() => {
        el.dispatchEvent(new MouseEvent("mousedown", { button, bubbles: true, cancelable: true }));
      });
    };
    press(control);
    press(editor, 2);
    expect(rootChildren(doc)).toEqual([]);
    press(editor);
    expect(rootChildren(doc)).toHaveLength(1);
  });

  it("stands no stand over a non-empty page", () => {
    const doc = emptyDoc();
    const p = doc.insertBlock("paragraph");
    doc.insertText(p, 0, "text");
    renderDoc(doc);
    expect(standOf(), "the non-empty page stands no stand").toBeNull();
  });

  it("stands nothing over the arrival (the untouched doc's no-version's stand)", () => {
    const doc = emptyDoc();
    renderDoc(doc);
    // The mount / the remote feed's guard stand nothing over the empty page:
    // no block, no write stamp (lastUpdatedAt stays the arrival's own).
    expect(rootChildren(doc)).toHaveLength(0);
    expect(doc.getBlock(`${doc.meta.id}-tail`)).toBeNull();
  });

  it("the mousedown over the stand materializes the first paragraph (a fresh id, not the reserved tail)", () => {
    const doc = renderDocStands(emptyDoc());
    const stand = standOf()!;
    expect(stand, "the stand should be rendered").not.toBeNull();
    act(() => {
      stand.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    // The first paragraph stands (one block).
    const children = rootChildren(doc);
    expect(children).toHaveLength(1);
    expect(doc.getBlock(children[0]!)?.type).toBe("paragraph");
    // The fresh id (not the reserved `${docId}-tail` — the trailing-paragraph
    // guarantee's own stand stays free).
    expect(children[0]).not.toBe(`${doc.meta.id}-tail`);
    expect(doc.getBlock(`${doc.meta.id}-tail`)).toBeNull();
    // The stand unmounts (the real block's row stands).
    expect(standOf()).toBeNull();
  });

  it("a second mousedown stands nothing (the one-shot stand)", () => {
    const doc = renderDocStands(emptyDoc());
    const stand = standOf()!;
    act(() => {
      stand.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    // A re-press over the still-standing stand (the block stood before the
    // re-render) stands nothing.
    const standAgain = standOf();
    if (standAgain !== null) {
      act(() => {
        standAgain.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      });
    }
    expect(rootChildren(doc)).toHaveLength(1);
  });

  it("keeps local input separate when a peer adds a row before the hint unmounts", () => {
    stubRangeRects();
    const doc = renderDocStands(emptyDoc());
    const hint = standOf()!;
    const page = hint.closest<HTMLElement>('[data-slot="docblocks/page"]')!;
    page.focus();
    window.getSelection()!.collapse(hint, 0);
    act(() => {
      doc.transact(() => doc.insertText(doc.insertBlock("paragraph"), 0, "Peer"));
      for (const data of ["M", "e"]) {
        page.dispatchEvent(
          new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data })
        );
      }
    });
    expect(rootChildren(doc).map((id) => doc.getText(id))).toEqual(["Peer", "Me"]);
  });

  it("commits the first paste at the hint without relying on beforeinput.data", () => {
    stubRangeRects();
    const doc = renderDocStands(emptyDoc());
    const hint = standOf()!;
    const page = hint.closest<HTMLElement>('[data-slot="docblocks/page"]')!;
    page.focus();
    window.getSelection()!.collapse(hint, 0);
    const clipboardData = { getData: (type: string) => (type === "text/plain" ? "Pasted" : "") };
    expect(fireEvent.paste(page, { clipboardData })).toBe(false);
    expect(rootChildren(doc).map((id) => doc.getText(id))).toEqual(["Pasted"]);
  });

  it("the first input over the pure container position materializes the first paragraph with the input's text", () => {
    stubRangeRects();
    const doc = renderDocStands(emptyDoc());
    const page = document.querySelector<HTMLElement>('[data-slot="docblocks/page"]');
    expect(page, "the page container should be rendered").not.toBeNull();
    // A pure container position (the caret at the container's start).
    const range = document.createRange();
    range.setStart(page!, 0);
    range.collapse(true);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const event = new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      data: "Hi",
      inputType: "insertText",
    });
    page!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const children = rootChildren(doc);
    expect(children).toHaveLength(1);
    expect(doc.getBlock(children[0]!)?.type).toBe("paragraph");
    expect(doc.getText(children[0]!)).toBe("Hi");
  });
});

/** Renders the doc and returns it (the stand's tests' read helper). */
function renderDocStands(doc: TestDoc): TestDoc {
  renderDoc(doc);
  return doc;
}
