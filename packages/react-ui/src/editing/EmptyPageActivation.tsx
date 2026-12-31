import { useTranslation } from "react-i18next";

import { type MouseEvent, type RefObject, useCallback, useLayoutEffect, useRef } from "react";

import type { Doc, TextPoint } from "docblocks-core";

import { useEditorContext } from "../editor-provider";
import { restoreSelection } from "./dom-offset";
import { materializeEmptyPageParagraph } from "./page-surface-dom";

/** The hint inherits editability so the page owns input even with a caret inside the hint. */
function EmptyPageActivation() {
  const { commandPalettePlaceholder } = useEditorContext();
  const { t } = useTranslation("editor");
  return (
    <div
      data-slot="docblocks/empty-page"
      data-placeholder={commandPalettePlaceholder ?? t("commandPalettePlaceholder")}
      className="min-h-(--docblocks-line-box-height) w-full cursor-text outline-none"
    />
  );
}

function useEmptyPageActivation(pageRef: RefObject<HTMLDivElement | null>, doc: Doc, empty: boolean) {
  const pending = useRef<TextPoint | null>(null);

  // Seat the caret as soon as the real row commits. Waiting for an animation
  // frame can lose a fast second keystroke or move the caret behind it.
  useLayoutEffect(() => {
    const point = pending.current;
    if (!point) return;
    pending.current = null;
    const page = pageRef.current;
    if (!page || page.getAttribute("contenteditable") !== "true") return;
    const inner = Array.from(page.querySelectorAll<HTMLElement>('[data-slot="docblocks/block-content"]')).find(
      (el) => el.dataset.blockId === point.blockId
    );
    if (!inner) return;
    page.focus({ preventScroll: true });
    restoreSelection(inner, point.offset, null);
  }, [empty, pageRef]);

  const activate = useCallback(
    (text: string) => {
      if (!empty) return false;
      const point = materializeEmptyPageParagraph(doc, text, pending.current);
      if (point === null) return false;
      pending.current = point;
      return true;
    },
    [doc, empty]
  );

  function onMouseDown(event: MouseEvent<HTMLElement>) {
    if (!empty || event.button !== 0 || event.defaultPrevented) return;
    const page = pageRef.current;
    const target = event.target;
    if (!page || !(target instanceof HTMLElement)) return;
    // Only the bare editor, page column and its direct empty children are
    // writing surfaces. In particular, leave attribute controls alone.
    const directChild =
      target.parentElement === page &&
      target.matches('[data-slot="docblocks/empty-page"], [data-slot="docblocks/rows"]');
    if (target !== event.currentTarget && target !== page && !directChild) return;
    if (activate("")) event.preventDefault();
  }

  return { activate: empty ? activate : null, onMouseDown };
}

export { EmptyPageActivation, useEmptyPageActivation };
