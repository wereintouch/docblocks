// @vitest-environment jsdom
// The page-frame's dangling's stands (the lenient's placeholder, no
// throw): the gone's frame's id, the missing's frameId (a canvas's frame
// at the root), and the surface-less's frame (the invalid's context's
// lenient's posture).
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createDoc, loadDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import { CREATED_AT } from "./frame-page.helpers";

type TestDoc = ReturnType<typeof createDoc>;

/** Simulate an older peer sending a page frame without its required reference. */
function seedLegacyFrame(doc: TestDoc, title?: string): string {
  const peer = loadDoc(doc.encode());
  const id = peer.insertBlock("frame", { frameId: "ref" });
  const block = peer.raw
    .getMap<{ get(key: string): { delete(key: string): void; set(key: string, value: string): void } }>("blocks")
    .get(id)!;
  const attrs = block.get("attrs");
  attrs.delete("frameId");
  if (title !== undefined) attrs.set("title", title);
  doc.applyUpdate(peer.encode());
  return id;
}

describe("the dangling's stands (the lenient placeholder — no throw)", () => {
  it("stands the placeholder over the gone frame's id", () => {
    const doc = createDoc({ id: "frame-page-gone-doc", createdAt: CREATED_AT });
    doc.insertBlock("frame", { frameId: "gone-frame" });
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    const placeholder = document.querySelector<HTMLElement>('[data-slot="docblocks/frame-page-missing"]');
    expect(placeholder).not.toBeNull();
    expect(placeholder!.textContent).toContain("Frame not found");
    expect(document.querySelector('[data-slot="docblocks/frame-page-window"]')).toBeNull();
  });

  it("stands the placeholder over the missing frameId (a canvas frame at the root)", () => {
    const doc = createDoc({ id: "frame-page-missing-doc", createdAt: CREATED_AT });
    seedLegacyFrame(doc);
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    const placeholder = document.querySelector<HTMLElement>('[data-slot="docblocks/frame-page-missing"]');
    expect(placeholder).not.toBeNull();
    expect(placeholder!.textContent).toContain("Frame not found");
  });

  it("stands the placeholder over the surface-less frame (the invalid context's lenient posture)", () => {
    const doc = createDoc({ id: "frame-page-surfaless-doc", createdAt: CREATED_AT });
    const stray = seedLegacyFrame(doc, "Stray");
    doc.insertBlock("frame", { frameId: stray });
    render(
      <EditorProvider doc={doc}>
        <Editor />
      </EditorProvider>
    );
    const placeholder = document.querySelector<HTMLElement>('[data-slot="docblocks/frame-page-missing"]');
    expect(placeholder).not.toBeNull();
    expect(placeholder!.textContent).toContain("Frame not found");
  });
});
