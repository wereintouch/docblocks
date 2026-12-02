/** The mention chip's display title's menu (the right-click's context menu):
 * the doc kind's stand over the edit's mode — the single item (the title's
 * editor's open). A plain fixed-positioned div (the viewport's coords) —
 * no Radix menu (the LinkMenu's parity: the release-open's buttonless-up
 * select's stand is the Radix item's gap, not the plain button's). The
 * position's clamp + the close's listeners stand in the hook (the
 * outside's pointerdown's exclusion needs both surfaces' refs). */
import { useTranslation } from "react-i18next";

import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";

/** The menu's width (px — the clamp's measure). */
const MENU_WIDTH_PX = 224;
/** The menu's viewport's edge margin (px). */
const VIEWPORT_MARGIN_PX = 6;

interface MentionTitleMenuProps {
  x: number;
  y: number;
  menuRef: RefObject<HTMLDivElement | null>;
  onEditTitle: () => void;
}

function MentionTitleMenu({ x, y, menuRef, onEditTitle }: MentionTitleMenuProps) {
  const { t } = useTranslation("editor");
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  // Clamp inside the viewport (the menu stands at the pointer — the first
  // frame stands hidden over the measure).
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (el === null) return;
    setPosition({
      left: Math.max(VIEWPORT_MARGIN_PX, Math.min(x, window.innerWidth - MENU_WIDTH_PX - VIEWPORT_MARGIN_PX)),
      top: Math.max(VIEWPORT_MARGIN_PX, Math.min(y, window.innerHeight - el.offsetHeight - VIEWPORT_MARGIN_PX)),
    });
  }, [x, y, menuRef]);

  return (
    <div
      ref={menuRef}
      role="menu"
      data-slot="docblocks/mention-title-menu"
      aria-label={t("mention.menuAria")}
      className={cn(
        "fixed z-modal flex flex-col gap-0.5 rounded-md border border-border bg-popover p-1 text-popover-foreground",
        "shadow-md",
        position === null && "opacity-0"
      )}
      style={position === null ? undefined : { left: position.left, top: position.top, width: MENU_WIDTH_PX }}
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <Button
        role="menuitem"
        variant="ghost"
        size="sm"
        className="h-8 w-full justify-start px-2 text-sm"
        onClick={onEditTitle}
      >
        {t("mention.changeTitle")}
      </Button>
    </div>
  );
}

export { MentionTitleMenu };
