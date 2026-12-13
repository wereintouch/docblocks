// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { MermaidCodeRenderer } from "../src/mermaid";
import { cellAt, cellMenuItem, flushFrames, rightClick } from "./table-context.helpers";

type Mode = "edit" | "view" | "published";

function setup(kind: "table" | "code" | "mermaid") {
  const doc = createDoc({ id: "grants", createdAt: "2026-10-10T00:00:00.000Z" });
  let id: string;
  if (kind === "table") {
    const table = doc.insertBlock("table", { cols: 1 });
    const row = doc.insertBlock("table-row", undefined, { parent: table });
    id = doc.insertBlock("table-cell", undefined, { parent: row });
  } else {
    id = doc.insertBlock("code", kind === "mermaid" ? { language: "mermaid" } : undefined);
    doc.insertText(id, 0, "hello");
  }
  const tree = (mode: Mode, publishedCopyable = false) => (
    <EditorProvider
      doc={doc}
      mode={mode}
      publishedDoc={doc}
      publishedCopyable={publishedCopyable}
      blockRenderers={{ code: MermaidCodeRenderer }}
    >
      <Editor />
    </EditorProvider>
  );
  const view = render(tree("edit"));
  return { doc, id, ...view, mode: (mode: Mode, copyable = false) => view.rerender(tree(mode, copyable)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("read-only action grants", () => {
  it("closes an open table menu on entering view and does not restore it in edit", async () => {
    const view = setup("table");
    rightClick(cellAt(0, 0));
    await cellMenuItem("Clear");
    view.mode("view");
    expect(document.querySelector('[data-slot="docblocks/table-cell-menu"]')).toBeNull();
    view.mode("edit");
    expect(document.querySelector('[data-slot="docblocks/table-cell-menu"]')).toBeNull();
  });

  it("cancels a held table menu gesture across an edit-view-edit transition", () => {
    const view = setup("table");
    const cell = cellAt(0, 0);
    fireEvent.contextMenu(cell, { button: 2, buttons: 2 });
    view.mode("view");
    view.mode("edit");
    fireEvent.pointerUp(document.body, { button: 2 });
    expect(document.querySelector('[data-slot="docblocks/table-cell-menu"]')).toBeNull();
  });

  it("cancels a scheduled table menu open across an edit-view-edit transition", async () => {
    const view = setup("table");
    fireEvent.contextMenu(cellAt(0, 0), { button: 2, buttons: 0 });
    view.mode("view");
    view.mode("edit");
    await act(flushFrames);
    expect(document.querySelector('[data-slot="docblocks/table-cell-menu"]')).toBeNull();
  });

  it.each(["transition", "unmount"])("does not paste a pending clipboard read after %s", async (end) => {
    let resolve!: (value: ClipboardItems) => void;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        read: () =>
          new Promise<ClipboardItems>((done) => {
            resolve = done;
          }),
      },
    });
    const view = setup("table");
    rightClick(cellAt(0, 0));
    fireEvent.click(await cellMenuItem("Paste"));
    if (end === "unmount") view.unmount();
    else {
      view.mode("view");
      view.mode("edit");
    }
    await act(async () => {
      resolve([{ types: ["text/plain"], presentationStyle: "unspecified", getType: async () => new Blob(["stale"]) }]);
      await flushFrames();
    });
    expect(view.doc.getChildren(view.id)).toEqual([]);
  });

  it.each(["view", "published"] as const)("does not write Mermaid mode in %s", (mode) => {
    const view = setup("mermaid");
    view.mode(mode);
    const before = JSON.stringify(view.doc.toJSON());
    const button = view.container.querySelector<HTMLButtonElement>('[data-mermaid-mode-button="preview"]');
    expect(button?.disabled).toBe(true);
    fireEvent.click(button!);
    expect(JSON.stringify(view.doc.toJSON())).toBe(before);
  });

  it("discards pending copy feedback after publication revokes copying", async () => {
    let resolve!: () => void;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((done) => {
            resolve = done;
          }),
      },
    });
    const view = setup("code");
    fireEvent.click(view.container.querySelector('[data-slot="docblocks/code-copy"]')!);
    view.mode("published");
    view.mode("edit");
    await act(async () => {
      resolve();
      await flushFrames();
    });
    expect(view.container.querySelector('[data-slot="docblocks/code-copy"][data-copied="true"]')).toBeNull();
  });

  it.each([
    ["view", false, true],
    ["published", false, false],
    ["published", true, true],
  ] as const)("code copy grant in %s with publishedCopyable=%s", async (mode, copyable, allowed) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const view = setup("code");
    view.mode(mode, copyable);
    const copy = view.container.querySelector('[data-slot="docblocks/code-copy"]');
    if (copy) fireEvent.click(copy);
    if (allowed) await waitFor(() => expect(writeText).toHaveBeenCalledWith("hello"));
    else expect(writeText).not.toHaveBeenCalled();
  });
});
