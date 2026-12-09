// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDoc, loadDoc, openDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";

/**
 * The document root's trailing-paragraph guarantee over the remote feed: a
 * peer's or the arriving state's write that leaves the tail non-text stands
 * a paragraph, and an empty page stands nothing (the empty page is the
 * editor's own stand, never a document write).
 */

const CREATED_AT = "2026-10-10T00:00:00.000Z";

describe("the trailing paragraph", () => {
  // No vitest globals in this package: register the RTL cleanup explicitly.
  afterEach(cleanup);

  it("a peer write leaving the tail non-text stands the trailing paragraph (the remote feed's guard)", async () => {
    const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const p = doc.insertBlock("paragraph");
    doc.insertText(p, 0, "text");

    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );

    // The peer's state: the doc's own snapshot forked, the database landed
    // over the tail, the full state applied as a remote update (no local
    // origin; a no-op over what the doc already stands).
    const fork = loadDoc(doc.encode());
    fork.insertBlock("database", { tableId: "ext-remote" });
    doc.applyUpdate(fork.encodeUpdate());
    expect(doc.getBlock(doc.getChildren(doc.meta.id)[doc.getChildren(doc.meta.id).length - 1]!)?.type).toBe("database");

    // The guard runs once the in-flight transaction settles (a microtask):
    // the editable trailing paragraph stands over the non-text tail, as
    // its own local write.
    await act(async () => {
      await new Promise<void>((resolve) => void queueMicrotask(() => void queueMicrotask(resolve)));
    });
    const sequence = doc.getChildren(doc.meta.id);
    const tailId = sequence[sequence.length - 1]!;
    expect(doc.getBlock(tailId)?.type).toBe("paragraph");
    expect(doc.getText(tailId)).toBe("");
  });

  it.each(["view", "unmount"] as const)("does not append a paragraph after switching to %s", async (exit) => {
    const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    const paragraph = doc.insertBlock("paragraph");
    const fork = loadDoc(doc.encode());
    const database = fork.insertBlock("database", { tableId: "ext-remote" });
    const editor = render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );

    act(() => doc.applyUpdate(fork.encodeUpdate()));
    const received = doc.encode();
    if (exit === "view") {
      editor.rerender(
        <EditorProvider doc={doc} mode="view">
          <Editor />
        </EditorProvider>
      );
    } else {
      editor.unmount();
    }
    await act(async () => {});

    expect(doc.getChildren(doc.meta.id)).toEqual([paragraph, database]);
    expect(doc.encode()).toEqual(received);
  });

  it("an arrival leaving the page empty stands no trailing paragraph (no local write)", async () => {
    const doc = openDoc({ id: "doc-1" });
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );

    // The existing document is empty: the server's state carries the root
    // block with no children (an unchanged empty document on open).
    const server = createDoc({ id: "doc-1", createdAt: CREATED_AT });
    act(() => {
      doc.applyUpdate(server.encode());
    });
    await act(async () => {
      await new Promise<void>((resolve) => void queueMicrotask(() => void queueMicrotask(resolve)));
    });

    expect(doc.getChildren("doc-1")).toEqual([]);
    expect(doc.getBlock("doc-1-tail")).toBeNull();
    // The write stamp is the arrived state's own creation date: no local
    // transaction ran (the feed's paragraph would have stamped it).
    expect(doc.lastUpdatedAt).toBe(CREATED_AT);
  });
});
