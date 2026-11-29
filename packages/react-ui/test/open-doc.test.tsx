// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDoc, openDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

/**
 * The consumer's "open an existing document" flow over `openDoc`: the doc
 * starts unwritten, the editor mounts over it, and the server's state lands
 * afterwards as the session's first update.
 */

const CREATED_AT = "2026-01-01T00:00:00Z";

/** The state of the existing document, as the server holds it. */
function serverState() {
  const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
  const first = doc.insertBlock("paragraph");
  doc.insertText(first, 0, "existing text");
  const second = doc.insertBlock("heading", { level: 2 });
  doc.insertText(second, 0, "Existing heading");
  return doc;
}

describe("openDoc over the editor", () => {
  afterEach(cleanup);

  it("renders the state that arrives after mount", () => {
    const doc = openDoc({ id: "doc-1" });
    const server = serverState();

    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    expect(screen.queryByText("existing text")).toBeNull();

    act(() => {
      doc.applyUpdate(server.encode());
    });

    expect(screen.getByText("existing text")).toBeDefined();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Existing heading");
    expect(doc.meta.title).toBe("");
    expect(doc.getChildren("doc-1")).toEqual(server.getChildren("doc-1"));
  });

  it("keeps the reads empty and the page blank on an unwritten doc", () => {
    const doc = openDoc({ id: "doc-1" });

    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );

    expect(doc.getChildren("doc-1")).toEqual([]);
    expect(doc.toJSON()).toEqual({ v: 1, id: "doc-1", title: "", createdAt: "", blocks: {} });
    // The page stands no rows; the editor's own empty stand renders.
    expect(screen.queryByText("existing text")).toBeNull();
  });
});
