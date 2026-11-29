// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useState } from "react";

import { createDoc, openDoc } from "docblocks-core";
import type { Doc } from "docblocks-core";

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

/**
 * Apply the state during the provider's render — the mount window a socket
 * frame lands in: the store is already seeded from the pre-state doc, the
 * doc subscription does not exist yet. The consumer's mount effect must
 * resync over what the subscription now covers.
 */
function ApplyDuringRender({ doc, state }: { doc: Doc; state: Uint8Array }) {
  const [applied] = useState(() => {
    doc.applyUpdate(state);
    return true;
  });
  return applied ? null : null;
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
  it("renders a state committed between the render and the mount subscription", () => {
    const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const first = doc.insertBlock("paragraph");
    doc.insertText(first, 0, "seeded before mount");

    const arriving = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const early = arriving.insertBlock("paragraph");
    arriving.insertText(early, 0, "arrived in the mount window");

    render(
      <EditorProvider doc={doc}>
        <ApplyDuringRender doc={doc} state={arriving.encode()} />
        <Editor />
      </EditorProvider>
    );

    // The store was seeded before the state landed; only the mount resync
    // brings it in (the change itself is invisible to the subscription).
    expect(screen.getByText("arrived in the mount window")).toBeDefined();
    expect(screen.getByText("seeded before mount")).toBeDefined();
  });
});
