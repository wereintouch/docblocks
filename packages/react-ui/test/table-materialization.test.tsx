// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { Doc, createDoc, validateDoc } from "docblocks-core";

import { Editor, EditorProvider, importDocument } from "../src/index";

const TABLE = '<table><tr><td rowspan="2"><strong>A</strong> plain</td><td>B</td></tr><tr><td>C</td></tr></table>';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.getSelection()?.removeAllRanges();
});

describe("table materialization", () => {
  it("imports merged cells and marked runs without per-cell block commands", () => {
    const doc = createDoc({ id: "import" });
    const insertBlock = vi.spyOn(Doc.prototype, "insertBlock");
    importDocument(doc, TABLE, "html");

    const [table] = doc.getChildren(doc.meta.id);
    const [firstRow, secondRow] = doc.getChildren(table!);
    const [anchor] = doc.getChildren(firstRow!);
    const [paragraph] = doc.getChildren(anchor!);
    expect(doc.getRuns(paragraph!)).toEqual([
      { text: "A", marks: { bold: true } },
      { text: " plain", marks: {} },
    ]);
    expect(doc.getBlock(anchor!)).toMatchObject({ attrs: { rowspan: 2 } });
    expect(doc.getChildren(secondRow!)).toHaveLength(1);
    expect(validateDoc(doc.toJSON())).toEqual([]);
    expect(insertBlock).not.toHaveBeenCalled();
  });

  it("pastes a table and leaves the caret before the marked suffix", async () => {
    const doc = createDoc({ id: "paste" });
    const seat = doc.insertBlock("paragraph");
    doc.insertText(seat, 0, "before ");
    doc.insertText(seat, 7, "tail", { bold: true });
    const { container } = render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    const inner = container.querySelector<HTMLElement>('[data-slot="docblocks/block-content"]')!;
    inner.focus();
    const range = document.createRange();
    range.setStart(inner.firstChild!, 7);
    range.collapse(true);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    const insertBlock = vi.spyOn(Doc.prototype, "insertBlock");
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: (type: string) => (type === "text/html" ? TABLE : "") },
    });
    act(() => {
      inner.dispatchEvent(event);
    });

    const [prefix, table, suffix] = doc.getChildren(doc.meta.id);
    expect(doc.getText(prefix!)).toBe("before ");
    expect(doc.getBlock(table!)).toMatchObject({ type: "table" });
    expect(doc.getRuns(suffix!)).toEqual([{ text: "tail", marks: { bold: true } }]);
    expect(insertBlock.mock.calls.every(([type]) => type !== "table-row" && type !== "table-cell")).toBe(true);
    const selection = window.getSelection()!;
    const suffixElement = container.querySelector(`[data-block-id="${suffix}"]`)!;
    await waitFor(() => {
      expect(suffixElement.contains(selection.anchorNode)).toBe(true);
      expect(selection.anchorOffset).toBe(0);
    });
  });
});
