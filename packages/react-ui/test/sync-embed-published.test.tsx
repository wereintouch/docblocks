// @vitest-environment jsdom
// The sync-embed over the published's stands (the viewer's stand, the
// editor's published's preview): the resolver's static-scope's contract —
// the render stands exactly the doc the resolver hands out (a snapshot's
// static stand, a live doc's track), read-only over the read-only stands.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { act } from "react";

import type { SyncEmbedRef } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider } from "../src/editor-provider";
import type { SyncEmbedResolver } from "../src/editor-provider";
import { MASTER_HEADING, MASTER_P1, seedMaster, seedOuter, wrapperOf } from "./sync-embed.helpers";
import type { TestDoc } from "./sync-embed.helpers";

/** A resolver that hands out the given master over `master-1` (null for
 *  any other ref). */
function resolverFor(master: TestDoc): SyncEmbedResolver {
  return (ref: SyncEmbedRef) => (ref.docId === "master-1" ? master : null);
}

/** The nested editor's root inside the sync-embed region (the master's
 *  editor, when resolved). */
function nestedEditorOf(): HTMLElement | null {
  return wrapperOf()?.querySelector<HTMLElement>('[data-slot="docblocks/editor"]') ?? null;
}

describe("the sync-embed over the published's stands (the resolver's static scope)", () => {
  it("the viewer's stand without a resolver stands the broken state (the page's alive)", () => {
    // The viewer's security stand: the doc the consumer passes IS the
    // published snapshot; no resolver over it.
    const snapshot = seedOuter({ docId: "master-1" });
    render(
      <EditorProvider doc={snapshot} accessLevel="viewer">
        <Editor />
      </EditorProvider>
    );

    const wrapper = wrapperOf()!;
    expect(wrapper.getAttribute("data-state")).toBe("broken");
    expect(wrapper.textContent).toContain("unavailable");
    expect(wrapper.querySelector('[data-slot="docblocks/sync-embed-body"]')).toBeNull();
    // The snapshot's page stands alive over the read-only stand (the
    // single editor's root, the read-only's mark).
    const editor = document.querySelector<HTMLElement>('[data-slot="docblocks/editor"]');
    expect(editor).not.toBeNull();
    expect(editor!.getAttribute("data-readonly")).toBe("true");
    expect(document.body.textContent).toContain("Outer paragraph");
  });

  it("the viewer's stand over a published master's snapshot stands the snapshot's text, static (the live master's stand off)", () => {
    // The consumer's published's stand: the resolver hands out the
    // master's published snapshot (a separate doc instance), not the live
    // master. The live master's divergence proves which doc stands.
    const liveMaster = seedMaster("master-1");
    liveMaster.insertText("m0001", 0, "Live edit: ");
    const masterSnapshot = seedMaster("master-1");
    const snapshotBefore = masterSnapshot.toJSON();

    const outerSnapshot = seedOuter({ docId: "master-1" });
    render(
      <EditorProvider doc={outerSnapshot} accessLevel="viewer" syncEmbedResolver={resolverFor(masterSnapshot)}>
        <Editor />
      </EditorProvider>
    );

    // The resolved stand: the snapshot's content, read-only.
    const wrapper = wrapperOf()!;
    expect(wrapper.getAttribute("data-state")).toBe("resolved");
    expect(wrapper.textContent).toContain(MASTER_HEADING);
    expect(wrapper.textContent).not.toContain("Live edit:");
    expect(nestedEditorOf()?.getAttribute("data-readonly")).toBe("true");

    // The live master's write stands no change over the embed (the
    // resolver's static scope: the render stands the snapshot it was
    // handed, and only it).
    act(() => {
      liveMaster.insertText("m0002", 0, "More live: ");
    });
    expect(wrapperOf()!.textContent).toContain(MASTER_P1);
    expect(wrapperOf()!.textContent).not.toContain("More live:");
    // The snapshot stands static over the render (no write into it).
    expect(masterSnapshot.toJSON()).toEqual(snapshotBefore);
  });

  it("the viewer's stand over a live master tracks the master's writes (the resolver's hands-out's stand)", () => {
    // The resolver's contract's other hand: a live doc's hands-out stands
    // the live's content — the embedded region tracks the master's writes
    // while the resolver keeps handing it out.
    const liveMaster = seedMaster("master-1");
    const outerSnapshot = seedOuter({ docId: "master-1" });
    render(
      <EditorProvider doc={outerSnapshot} accessLevel="viewer" syncEmbedResolver={resolverFor(liveMaster)}>
        <Editor />
      </EditorProvider>
    );

    const wrapper = wrapperOf()!;
    expect(wrapper.getAttribute("data-state")).toBe("resolved");
    expect(wrapper.textContent).toContain(MASTER_HEADING);

    act(() => {
      liveMaster.insertText("m0002", 0, "More live: ");
    });
    expect(wrapperOf()!.textContent).toContain(`More live: ${MASTER_P1}`);
    expect(wrapperOf()!.textContent).toContain("More live:");
  });

  it("the editor's published's preview stands the sync-embed read-only over the snapshot (the live doc's stand off)", () => {
    // The editor's published's preview: the live doc (the editor's draft)
    // stands the `doc` prop, the snapshot stands the `publishedDoc` — the
    // preview renders the snapshot's sync-embed over the inherited
    // read-only stand.
    const live = seedOuter({ docId: "master-1" });
    const liveParagraph = live.getChildren(live.meta.id)[0]!;
    live.insertText(liveParagraph, 0, "Draft: ");
    const snapshot = seedOuter({ docId: "master-1" });
    const snapshotBefore = snapshot.toJSON();
    const liveMaster = seedMaster("master-1");
    const masterSnapshot = seedMaster("master-1");

    render(
      <EditorProvider
        doc={live}
        mode="published"
        publishedDoc={snapshot}
        syncEmbedResolver={resolverFor(masterSnapshot)}
      >
        <Editor />
      </EditorProvider>
    );

    // The preview's stand: the snapshot's page (the draft's divergence
    // stands off), the embed's resolved read-only content.
    expect(document.body.textContent).toContain("Outer paragraph");
    expect(document.body.textContent).not.toContain("Draft:");
    const editor = document.querySelector<HTMLElement>('[data-slot="docblocks/editor"]')!;
    expect(editor.getAttribute("data-mode")).toBe("published");
    expect(editor.getAttribute("data-readonly")).toBe("true");
    const wrapper = wrapperOf()!;
    expect(wrapper.getAttribute("data-state")).toBe("resolved");
    expect(wrapper.textContent).toContain(MASTER_HEADING);
    expect(nestedEditorOf()?.getAttribute("data-readonly")).toBe("true");

    // The live master's write stands no change (the resolver's snapshot's
    // hands-out's stand), the snapshot stands static over the render.
    act(() => {
      liveMaster.insertText("m0002", 0, "More live: ");
    });
    expect(wrapperOf()!.textContent).not.toContain("More live:");
    expect(snapshot.toJSON()).toEqual(snapshotBefore);
  });
});
