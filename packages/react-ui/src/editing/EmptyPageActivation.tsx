/**
 * The empty page's input stand: a local contenteditable that stands over an
 * empty page (the full document, the page view, the edit mode) so the page
 * has a visible, focusable caret home while the root holds no blocks. The
 * FIRST gesture (the mousedown over the stand) materializes the first
 * paragraph (one transaction, one undo step, one wire update) and seats the
 * caret in it; from there the real block's input path takes over (the normal
 * page surface's commit). Nothing is written while the stand merely stands —
 * an untouched document stands no version.
 *
 * The first paragraph takes a FRESH id (not the reserved `${docId}-tail`):
 * the reserved id is the trailing-paragraph guarantee's own stand, and
 * consuming it here would leave a later non-text tail without its editable
 * paragraph (the guarantee is a no-op once the reserved block stands). Two
 * peers' simultaneous first gestures stand one paragraph each — the rare
 * race converges over the wire to two lines, each peer's text intact.
 *
 * The stand's own content is never committed (the store-driven swap renders
 * the real paragraph the moment one stands, unmounting the stand), so it
 * stands no input/paste handlers of its own: the page surface dispatches
 * container-targeted input, and the seat re-targets the caret into the
 * materialized block's inner on the next frame.
 */
import { useTranslation } from "react-i18next";

import { useRef } from "react";
import type { MouseEvent } from "react";

import { useEditorContext } from "../editor-provider";
import { focusCaretIn } from "./block-commands";

function EmptyPageActivation() {
  const { doc, commandPalettePlaceholder } = useEditorContext();
  const { t: tEditor } = useTranslation("editor");
  const ref = useRef<HTMLDivElement | null>(null);
  // The one-shot stand: the first gesture materializes; a re-press over an
  // already-materialized page (the block stood before the re-render) stands
  // nothing (the real block's own input path owns the seat).
  const materializedRef = useRef(false);

  const onMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (materializedRef.current) return;
    // The stand stands only over the empty page, but a concurrent peer's
    // block may have stood between the render and the press: materialize
    // only while the root still holds no blocks.
    const rootId = doc.meta.id;
    if (doc.getChildren(rootId).length !== 0) return;
    const scope = ref.current?.closest<HTMLElement>('[data-slot="docblocks/editor"]') ?? document;
    let paragraph: string | null = null;
    try {
      doc.transact(() => {
        // Re-check inside the transaction (the transact's frame may have
        // outlived the empty stand over a concurrent write).
        if (doc.getChildren(rootId).length !== 0) return;
        paragraph = doc.insertBlock("paragraph", undefined, { parent: rootId });
      });
    } catch {
      // A rejected insertion (the doc closed mid-gesture): the stand stands
      // and the gesture is a no-op.
      return;
    }
    if (paragraph === null) return;
    materializedRef.current = true;
    // The seat into the materialized block's inner (the real block's input
    // path takes over from there). preventDefault keeps the browser from
    // seating the caret in the stand (which is unmounting) — the focus lands
    // in the block's inner over the next frame.
    event.preventDefault();
    focusCaretIn(paragraph, 0, scope);
  };

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-slot="docblocks/empty-page"
      data-placeholder={commandPalettePlaceholder ?? tEditor("commandPalettePlaceholder")}
      className="min-h-(--docblocks-line-box-height) w-full cursor-text outline-none"
      onMouseDown={onMouseDown}
    />
  );
}

export { EmptyPageActivation };
