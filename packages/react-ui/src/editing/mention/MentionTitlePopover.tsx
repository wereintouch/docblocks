/** The mention chip's display title's popover (the title's editor): the
 * input's prefill over the chip's current display + the check's commit +
 * the circular arrow's reset (the LinkPopover's parity). A plain
 * fixed-positioned portaled div (the viewport's coords — the card host's
 * stand; the anchor chip's rect over the open's point, the above's flip
 * over the viewport's top, the horizontal's clamp). Enter / the apply
 * stands the commit (the hook's action — the setMark's one transaction),
 * the Escape stands the close over the document's capture (the no-write's
 * stand), the input's blur stands the close (the focus's loss's stand — the
 * button's press keeps the input's focus over the popover's mousedown's
 * suppress). The outside's press's close stands in the hook (the menu's /
 * the popover's exclusion over the surfaces' own refs). */
import { useTranslation } from "react-i18next";

import { useLayoutEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent, RefObject } from "react";

import { Button } from "../../shared/ui/Button";
import { Input } from "../../shared/ui/Input";
import { cn } from "../../shared/ui/cn";
import { Check, RotateCcw } from "../../shared/ui/icons";
import { preventDefault } from "../../shared/utils";

/** The popover's width (px — the input's field's stand). */
const POPOVER_WIDTH_PX = 288;
/** The chip's edge to the popover's anchor's gap (px — the flip's margin). */
const POPOVER_GAP_PX = 8;
/** The popover's viewport's edge margin (px — the clamp's stand). */
const VIEWPORT_MARGIN_PX = 6;

interface MentionTitlePopoverProps {
  chip: HTMLElement;
  value: string;
  /** The chip's current display (the commit's disabled's stand). */
  current: string;
  /** The chip's user-set title (the reset's visibility's stand). */
  title: string | null;
  popoverRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onApply: () => void;
  onReset: () => void;
  onClose: () => void;
}

function MentionTitlePopover({
  chip,
  value,
  current,
  title,
  popoverRef,
  inputRef,
  onChange,
  onApply,
  onReset,
  onClose,
}: MentionTitlePopoverProps) {
  const { t } = useTranslation("editor");
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  // The input's focus + the selection (the prefill's edit's stand) over the
  // mount (the first frame stands hidden over the measure). The focus never
  // scrolls: the popover's box would otherwise pull the document to itself.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input === null) return;
    input.focus({ preventScroll: true });
    input.select();
  }, [inputRef]);

  // Anchor at the chip's edge (below it, over the above's flip when there
  // is no room), clamped inside the viewport (measured over the layout
  // effect — the first frame stands hidden).
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (el === null) return;
    const rect = chip.getBoundingClientRect();
    const height = el.offsetHeight;
    const below = rect.bottom + POPOVER_GAP_PX;
    const top =
      below + height > window.innerHeight ? Math.max(VIEWPORT_MARGIN_PX, rect.top - POPOVER_GAP_PX - height) : below;
    setPosition({
      left: Math.min(
        Math.max(VIEWPORT_MARGIN_PX, rect.left),
        Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - POPOVER_WIDTH_PX - VIEWPORT_MARGIN_PX)
      ),
      top,
    });
  }, [chip, popoverRef]);

  // The form control's press stands the default's stand (the input's focus
  // + the caret's seat over the click — the suppression would keep a lost
  // focus on the body and the typing would land nowhere). The other's
  // stands the selection's life over the edit (the button's / the
  // padding's press's no-clobber — the blur's cancel's no-double's stand).
  const handleMouseDown = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (target !== null && target.closest("input, textarea") !== null) return;
    preventDefault(event);
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      data-slot="docblocks/mention-title-popover"
      aria-label={t("mention.titleAria")}
      className={cn(
        "fixed z-modal rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md",
        position === null && "opacity-0"
      )}
      style={
        position === null
          ? // The first frame stands out of the viewport (the measure's
            // effect below supplies the coordinates before the paint).
            { width: POPOVER_WIDTH_PX, left: -POPOVER_WIDTH_PX, top: 0 }
          : { width: POPOVER_WIDTH_PX, left: position.left, top: position.top }
      }
      onMouseDown={handleMouseDown}
    >
      <div className="flex items-center gap-1.5">
        <Input
          ref={inputRef}
          data-slot="docblocks/mention-title-input"
          size="sm"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // The no-bubble's stand over the editor root's keys (the
            // popover's commit's stand only). The Escape stands the
            // document's stand over the capture (the input's own key's
            // no-double's stand).
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              onApply();
            }
          }}
          onBlur={onClose}
        />
        <Button
          data-slot="docblocks/mention-title-apply"
          variant="ghost"
          size="sm"
          className="size-7 shrink-0"
          aria-label={t("mention.changeTitle")}
          disabled={value.trim() === "" || value.trim() === current}
          onClick={onApply}
        >
          <Check className="size-4" />
        </Button>
        {title !== null && (
          <Button
            data-slot="docblocks/mention-title-reset"
            variant="ghost"
            size="sm"
            className="size-7 shrink-0"
            aria-label={t("mention.reset")}
            onClick={onReset}
          >
            <RotateCcw className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export { MentionTitlePopover };
