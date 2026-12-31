import { useTranslation } from "react-i18next";

import { Button } from "../shared/ui/Button";
import { Maximize, Minus, Plus } from "../shared/ui/icons";
import { preventDefault } from "../shared/utils";

const FRAME_PAGE_DEFAULT_ZOOM_PERCENT = 100;
const MIN_ZOOM_PERCENT = 25;
const MAX_ZOOM_PERCENT = 200;
const ZOOM_STEP_PERCENT = 25;
const ZOOM_BUTTON_CLASS = "size-7 aria-disabled:opacity-50";

interface FramePageMenuProps {
  zoomPercent: number;
  onZoomChange: (zoomPercent: number) => void;
  onMaximize: () => void;
}

function FramePageMenu({ zoomPercent, onZoomChange, onMaximize }: FramePageMenuProps) {
  const { t } = useTranslation("frame");
  const atMin = zoomPercent <= MIN_ZOOM_PERCENT;
  const atMax = zoomPercent >= MAX_ZOOM_PERCENT;
  const zoomIn = () => {
    if (!atMax) onZoomChange(Math.min(MAX_ZOOM_PERCENT, zoomPercent + ZOOM_STEP_PERCENT));
  };
  const zoomOut = () => {
    if (!atMin) onZoomChange(Math.max(MIN_ZOOM_PERCENT, zoomPercent - ZOOM_STEP_PERCENT));
  };
  const resetZoom = () => onZoomChange(FRAME_PAGE_DEFAULT_ZOOM_PERCENT);

  return (
    // The padding reaches the window's top edge so moving upward never exits the hover group.
    <div
      className="
        pointer-events-none absolute right-0 bottom-full z-20 max-w-full pb-0.5
        group-focus-within/frame:pointer-events-auto
        group-hover/frame:pointer-events-auto
        [@media(hover:none)]:pointer-events-auto
      "
      onMouseDown={preventDefault}
    >
      <div
        data-slot="docblocks/frame-page-menu"
        className="
          flex flex-wrap items-center justify-end gap-0.5 rounded-(--docblocks-radius)
          border-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color)
          bg-(--docblocks-page-card-background) p-0.5 text-(--docblocks-text-color) opacity-0
          shadow-(--docblocks-formatbar-shadow) transition-opacity
          group-focus-within/frame:opacity-100
          group-hover/frame:opacity-100
          [@media(hover:none)]:opacity-100
        "
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("page.zoomOut")}
          title={t("page.zoomOut")}
          aria-disabled={atMin}
          className={ZOOM_BUTTON_CLASS}
          onClick={zoomOut}
        >
          <Minus className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("page.zoomReset")}
          title={t("page.zoomReset")}
          className="h-7 w-auto px-1 text-xs tabular-nums"
          onClick={resetZoom}
        >
          {zoomPercent}%
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("page.zoomIn")}
          title={t("page.zoomIn")}
          aria-disabled={atMax}
          className={ZOOM_BUTTON_CLASS}
          onClick={zoomIn}
        >
          <Plus className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          data-slot="docblocks/frame-page-maximize"
          aria-haspopup="dialog"
          aria-label={t("page.fullscreen")}
          title={t("page.fullscreenTitle")}
          className="size-7"
          onClick={onMaximize}
        >
          <Maximize className="size-4" />
        </Button>
        <span role="status" className="sr-only">
          {t("page.zoomLevel", { zoom: zoomPercent })}
        </span>
      </div>
    </div>
  );
}

export { FRAME_PAGE_DEFAULT_ZOOM_PERCENT, FramePageMenu };
