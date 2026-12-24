// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlockRendererMap } from "../src/blocks";
import { EditorProvider } from "../src/editor-provider";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("renderer recovery", () => {
  it.each(["replace", "remove"])("recovers when the throwing renderer is changed: %s", (change) => {
    const doc = createDoc({ id: "recovery" });
    const id = doc.insertBlock("paragraph");
    doc.insertText(id, 0, "original text");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const throwing: BlockRendererMap = {
      paragraph: () => {
        throw new Error("bad renderer");
      },
    };
    const replacement: BlockRendererMap = { paragraph: () => <div>replacement renderer</div> };
    const view = (renderers: BlockRendererMap) => (
      <EditorProvider doc={doc} blockRenderers={renderers}>
        <Editor />
      </EditorProvider>
    );
    const result = render(view(throwing));
    expect(document.querySelector('[data-slot="docblocks/render-error"]')).not.toBeNull();
    const calls = errors.mock.calls.filter((args) => String(args[0]).includes("a block renderer threw")).length;
    result.rerender(view({ ...throwing }));
    expect(errors.mock.calls.filter((args) => String(args[0]).includes("a block renderer threw"))).toHaveLength(calls);
    result.rerender(view(change === "replace" ? replacement : {}));
    expect(document.querySelector('[data-slot="docblocks/render-error"]')).toBeNull();
    expect(screen.getByText(change === "replace" ? "replacement renderer" : "original text")).toBeDefined();
  });

  it("retries a replacement that throws only once and stays failed on unrelated registry changes", () => {
    const doc = createDoc({ id: "still-failing" });
    doc.insertBlock("paragraph");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const first: BlockRendererMap = {
      paragraph: () => {
        throw new Error("first");
      },
    };
    const second: BlockRendererMap = {
      paragraph: () => {
        throw new Error("second");
      },
    };
    const view = (renderers: BlockRendererMap) => (
      <EditorProvider doc={doc} blockRenderers={renderers}>
        <Editor />
      </EditorProvider>
    );
    const result = render(view(first));
    result.rerender(view(second));
    const boundaryErrors = () => errors.mock.calls.filter((args) => String(args[0]).includes("a block renderer threw"));
    expect(boundaryErrors()).toHaveLength(2);
    result.rerender(view({ ...second, divider: () => <div /> }));
    expect(boundaryErrors()).toHaveLength(2);
    expect(document.querySelector('[data-slot="docblocks/render-error"]')).not.toBeNull();
  });
});
