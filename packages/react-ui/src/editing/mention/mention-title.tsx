/** The mention chip's display title's editor's wiring: the right-click's
 * context menu's stand (the doc kind's stand over the edit's mode — the
 * read-only's / the user kind's no-menu's stand: the native's stand) + the
 * title's popover's open over the menu's item. The title is the mark's
 * attribute: the set / the reset stand the setMark's one-transaction (one
 * undo step), the run's text (the logical text's source) stands untouched.
 * The surfaces' portaled hosts stand over the body (the card host's stand);
 * the anchor chip's removal closes the standing surface (the card host's
 * observer's parity — the text DOM is imperative, the re-rendered chip
 * stands no React signal). The close's explicit's paths (the Escape over
 * the capture's document, the outside's pointerdown over the surfaces'
 * exclusion) stand here over both surfaces' refs (the LinkMenu's parity).
 */
import { createPortal } from "react-dom";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";

import type { Doc } from "docblocks-core";

import { useEditorContext } from "../../editor-provider";
import { MENTION_TEXT_ATTR, MENTION_TITLE_ATTR } from "../../text";
import { caretOffsetIn } from "../dom-offset";
import { chipSlot } from "../dom-offset-nodes";
import { MentionTitleMenu } from "./MentionTitleMenu";
import { MentionTitlePopover } from "./MentionTitlePopover";

const CHIP_SELECTOR = '[data-slot="docblocks/mention"]';
const EDITOR_ROOT_SELECTOR = '[data-slot="docblocks/editor"]';
const INNER_SELECTOR = '[data-slot="docblocks/block-content"]';

/** The chip's target over its attrs (the kind / id's stand). Null over a
 *  malformed stand. */
function chipMentionOf(chip: HTMLElement): { kind: "user" | "doc"; id: string } | null {
  const kind = chip.getAttribute("data-mention-kind");
  const id = chip.getAttribute("data-mention-id");
  if ((kind !== "user" && kind !== "doc") || id === null) return null;
  return { kind, id };
}

/** The title's set / reset over the chip's mark (the setMark's
 *  one-transaction's stand — the input's `title` over the set, the absence
 *  over the reset; the run's text stands untouched). */
function setMentionTitle(doc: Doc, chip: HTMLElement, title: string | null): void {
  const mention = chipMentionOf(chip);
  const inner = chip.closest<HTMLElement>(INNER_SELECTOR);
  const row = chip.closest<HTMLElement>("[data-block-id]");
  if (mention === null || inner === null || row === null) return;
  const blockId = row.dataset.blockId;
  if (blockId === undefined) return;
  // The chip's flat range: the slot over the chip's start + the stored
  // projection's length (the logical text's source — the display label's
  // length never counts).
  const slot = chipSlot(chip, false);
  const from = caretOffsetIn(inner, slot.node, slot.offset);
  const to = from + (chip.getAttribute(MENTION_TEXT_ATTR) ?? "").length;
  if (to <= from) return;
  doc.transact(() => {
    doc.setMark(blockId, from, to, {
      type: "mention",
      kind: mention.kind,
      id: mention.id,
      ...(title !== null ? { title } : {}),
    });
  });
}

/** The menu's state (the open's point over the anchor chip). */
interface MenuState {
  x: number;
  y: number;
  chip: HTMLElement;
}

/** The popover's state (the anchor chip over its current's display). */
interface PopoverState {
  chip: HTMLElement;
  /** The chip's current display (the prefill's source + the commit's
   *  unchanged's stand). */
  current: string;
  /** The chip's user-set title (the reset's visibility's stand). */
  title: string | null;
}

function useMentionTitle(
  rootRef: RefObject<HTMLElement | null>,
  viewMode: boolean
): {
  node: ReactNode;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => boolean;
  close: () => void;
} {
  const { doc, mentionProvider } = useEditorContext();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [value, setValue] = useState("");
  const menuRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = useCallback(() => {
    setMenu(null);
    setPopover(null);
  }, []);

  /** The root's contextmenu: over the doc kind's chip — the menu (the
   *  native's suppress); otherwise — the native's stand (the caller chains
   *  over the link's anchor's stand). */
  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>): boolean => {
      if (viewMode) return false;
      const target = event.target instanceof Element ? event.target : null;
      if (target === null) return false;
      const chip = target.closest<HTMLElement>(CHIP_SELECTOR);
      if (chip === null) return false;
      // A nested editor's chip belongs to that editor's own root.
      const root = rootRef.current;
      if (root === null || chip.closest(EDITOR_ROOT_SELECTOR) !== root) return false;
      // The doc kind's stand only (the user kind's title stands no menu).
      if (chip.getAttribute("data-mention-kind") !== "doc") return false;
      event.preventDefault();
      setPopover(null);
      setMenu({ x: event.clientX, y: event.clientY, chip });
      return true;
    },
    [rootRef, viewMode]
  );

  /** The menu's item: the title's editor's open (the prefill over the
   *  chip's current display — the mark's title / the consumer's live
   *  resolution / the stored text). */
  const openPopover = useCallback(
    (chip: HTMLElement) => {
      const mention = chipMentionOf(chip);
      if (mention === null) return;
      const title = chip.getAttribute(MENTION_TITLE_ATTR);
      const current =
        title ??
        mentionProvider?.resolveLabel?.(mention.kind, mention.id) ??
        chip.getAttribute(MENTION_TEXT_ATTR) ??
        "";
      setValue(current);
      setMenu(null);
      setPopover({ chip, current, title });
    },
    [mentionProvider]
  );

  /** The commit (the check's button / the Enter's stand): the empty's /
   *  the unchanged's no-write's stand — the document stands no version. */
  const apply = useCallback(() => {
    const standing = popover;
    const next = value.trim();
    if (standing === null || next === "" || next === standing.current) return;
    setMentionTitle(doc, standing.chip, next);
    close();
  }, [popover, value, doc, close]);

  /** The reset (the circular arrow's stand): the title's removal — the
   *  display falls back to the consumer's live resolution. */
  const reset = useCallback(() => {
    const standing = popover;
    if (standing === null || standing.title === null) return;
    setMentionTitle(doc, standing.chip, null);
    close();
  }, [popover, doc, close]);

  // The close's explicit's paths (the LinkMenu's parity): the Escape (the
  // capture's document's stand) + the outside's pointerdown (the capture's
  // document's stand over the surfaces' own press's exclusion).
  useLayoutEffect(() => {
    if (menu === null && popover === null) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const menuEl = menuRef.current;
      const popoverEl = popoverRef.current;
      const insideMenu = menuEl !== null && menuEl.contains(target);
      const insidePopover = popoverEl !== null && popoverEl.contains(target);
      if (!insideMenu && !insidePopover) close();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [menu, popover, close]);

  // The anchor chip's removal (the card host's observer's parity — the
  // text DOM is imperative, the re-rendered / the removed chip stands no
  // React signal): the standing surface drops.
  useLayoutEffect(() => {
    const chip = menu?.chip ?? popover?.chip;
    const root = rootRef.current;
    if (chip === undefined || root === null || !chip.isConnected) return;
    const observer = new MutationObserver(() => {
      if (!chip.isConnected) close();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [menu, popover, rootRef, close]);

  // The surfaces' portaled hosts (the card host's stand — the standard's
  // tokens over the editor root's absence).
  const node =
    menu === null && popover === null
      ? null
      : createPortal(
          <>
            {menu !== null && (
              <MentionTitleMenu x={menu.x} y={menu.y} menuRef={menuRef} onEditTitle={() => openPopover(menu.chip)} />
            )}
            {popover !== null && (
              <MentionTitlePopover
                chip={popover.chip}
                value={value}
                current={popover.current}
                title={popover.title}
                popoverRef={popoverRef}
                inputRef={inputRef}
                onChange={setValue}
                onApply={apply}
                onReset={reset}
                onClose={close}
              />
            )}
          </>,
          document.body
        );

  return { node, onContextMenu, close };
}

export { useMentionTitle };
