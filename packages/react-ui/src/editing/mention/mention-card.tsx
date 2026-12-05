/**
 * Positions consumer-provided hover cards. A card closes on pointer exit,
 * Escape, scroll, or removal of the chip that anchors it.
 */
import { createPortal } from "react-dom";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

import type { MentionMark } from "docblocks-core";

import { useEditorContext } from "../../editor-provider";
import { CHIP_SELECTOR, mentionMarkOf } from "./mention-target";

const CARD_SELECTOR = '[data-slot="docblocks/mention-card"]';
const EDITOR_ROOT_SELECTOR = '[data-slot="docblocks/editor"]';

/** The hover's stands: the open's delay (a read-through is not a target)
 *  and the close's grace over the zone's exit (the chip → card's move
 *  stands inside it). */
const HOVER_OPEN_MS = 400;
const HOVER_CLOSE_MS = 150;

/** The card's stand over the anchor (the viewport's fixed coordinates, the
 *  8px's gap, the 8px's viewport margin). */
const CARD_GAP = 8;
const CARD_MARGIN = 8;

interface OpenStand {
  mention: MentionMark;
  /** The anchor chip (the removal's watch target + the position's source). */
  chip: HTMLElement;
  left: number;
  top: number;
  /** False before the first placement (the host measures itself, then
   *  stands visible — no first-frame flash). */
  placed: boolean;
}

/** The editor root's mention card layer (the provider's `mentionInteractions`'
 *  stand; the null's stand renders nothing). The returned node is the
 *  portaled host (or null) — the caller renders it over the root. `close`
 *  drops a standing card (and its pending open) — the caller's view
 *  switch's stand. */
function useMentionCard(rootRef: RefObject<HTMLElement | null>): { node: ReactNode; close: () => void } {
  const { mentionInteractions } = useEditorContext();
  const [open, setOpen] = useState<OpenStand | null>(null);
  const openRef = useRef<OpenStand | null>(null);
  openRef.current = open;
  const pendingRef = useRef<{ chip: HTMLElement; timer: number } | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  const cancelTimers = () => {
    if (pendingRef.current !== null) {
      window.clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  // The standing card's (and the pending open's) drop — the caller's view
  // switch closes the surface.
  const close = useCallback(() => {
    cancelTimers();
    setOpen(null);
  }, []);

  // Document listeners scope hover to this editor and its portaled card,
  // excluding nested editor instances.
  useEffect(() => {
    if (mentionInteractions === null) return;

    /** The event target scoped to this editor's stand; null when the
     *  target stands outside it or over a nested editor's root. */
    const scopedTarget = (target: EventTarget | null): Element | null => {
      if (!(target instanceof Element)) return null;
      const rootEl = rootRef.current;
      if (rootEl === null || !rootEl.contains(target)) return null;
      const nearestRoot = target.closest(EDITOR_ROOT_SELECTOR);
      if (nearestRoot !== null && nearestRoot !== rootEl) return null;
      return target;
    };

    const over = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const ownCard = hostRef.current;
      if (ownCard !== null && target.closest(CARD_SELECTOR) === ownCard) {
        // The card's hover: the pointer is over the consumer's card content
        // — the close's grace cancels (the chip's target stands).
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        return;
      }
      const scoped = scopedTarget(target);
      const chip = scoped !== null ? (scoped.closest<HTMLElement>(CHIP_SELECTOR) ?? null) : null;
      if (chip === null) {
        // The exit zone (neither the chip nor the card): the close's grace
        // (a re-entry over the chip or the card cancels it before the fire).
        if (closeTimerRef.current !== null) return;
        if (openRef.current === null && pendingRef.current === null) return;
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          if (pendingRef.current !== null) {
            window.clearTimeout(pendingRef.current.timer);
            pendingRef.current = null;
          }
          setOpen(null);
        }, HOVER_CLOSE_MS);
        return;
      }
      // The chip's hover: the close's grace cancels. The open's delay runs
      // for a new chip (a same-chip hover stands the pending/open stand; a
      // different chip invalidates the previous chip's pending — its open
      // must not fire while the pointer stands over the new one), and the
      // open card closes immediately (the pointer is over a different
      // target).
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      const opened = openRef.current;
      if (chip === opened?.chip) return;
      if (pendingRef.current !== null) {
        if (pendingRef.current.chip === chip) return;
        window.clearTimeout(pendingRef.current.timer);
        pendingRef.current = null;
      }
      if (opened !== null) setOpen(null);
      pendingRef.current = {
        chip,
        timer: window.setTimeout(() => {
          pendingRef.current = null;
          const mark = mentionMarkOf(chip);
          if (mark === null) return;
          const rect = chip.getBoundingClientRect();
          setOpen({ mention: mark, chip, left: rect.left, top: rect.top - CARD_GAP, placed: false });
        }, HOVER_OPEN_MS),
      };
    };

    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && openRef.current !== null) setOpen(null);
    };
    const scroll = () => {
      // Any scroll shifts the anchor's stand (the page's scroll) — the
      // hover preview's close, not a reposition.
      if (openRef.current !== null) setOpen(null);
    };

    document.addEventListener("pointerover", over);
    document.addEventListener("keydown", keydown);
    document.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("scroll", scroll, true);
      cancelTimers();
      setOpen(null);
    };
  }, [mentionInteractions, rootRef]);

  // The anchor chip's removal: the text DOM is imperative (the runs-dom's
  // rewrite is no React pass), so a doc change that re-renders the chip
  // (a text edit, a block's removal, the remote's sync) stands no React
  // signal over it — a MutationObserver over the editor root (the chip's
  // ancestor, always connected) stands while the card is open.
  useEffect(() => {
    if (open === null) return;
    const chip = open.chip;
    const rootEl = rootRef.current;
    if (rootEl === null) return;
    const observer = new MutationObserver(() => {
      if (!chip.isConnected) setOpen(null);
    });
    observer.observe(rootEl, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, rootRef]);

  // The placement: the host's first measure (the hidden's stand), then the
  // final's position (the above's stand, the below's flip over the
  // viewport's top, the horizontal's clamp).
  useLayoutEffect(() => {
    if (open === null || open.placed) return;
    const host = hostRef.current;
    if (host === null) return;
    const chipRect = open.chip.getBoundingClientRect();
    const width = host.offsetWidth;
    const height = host.offsetHeight;
    let top = chipRect.top - CARD_GAP - height;
    if (top < CARD_MARGIN) top = chipRect.bottom + CARD_GAP;
    const left = Math.min(
      Math.max(CARD_MARGIN, chipRect.left),
      Math.max(CARD_MARGIN, window.innerWidth - width - CARD_MARGIN)
    );
    setOpen((prev) => (prev !== null && prev.chip === open.chip ? { ...prev, left, top, placed: true } : prev));
  }, [open]);

  // The `renderCard`'s null stand: no card for this target — the host stands
  // nothing (an empty host would be an invisible 0x0 stand).
  let content: ReactNode = null;
  if (open !== null && mentionInteractions !== null) content = mentionInteractions.renderCard(open.mention);
  if (open === null || mentionInteractions === null || content === null) return { node: null, close };
  const node = createPortal(
    <div
      ref={hostRef}
      data-slot="docblocks/mention-card"
      data-mention-kind={open.mention.kind}
      data-mention-id={open.mention.id}
      aria-hidden
      className="z-modal"
      style={{
        position: "fixed",
        left: open.left,
        top: open.top,
        width: "fit-content",
        visibility: open.placed ? "visible" : "hidden",
      }}
    >
      {content}
    </div>,
    document.body
  );
  return { node, close };
}

export { useMentionCard };
