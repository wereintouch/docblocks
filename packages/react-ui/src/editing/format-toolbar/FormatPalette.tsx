import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { useEditorContext } from "../../editor-provider";
import { Button } from "../../shared/ui/Button";
import { ColorChip } from "../../shared/ui/ColorChip";
import { ColorSwatches } from "../../shared/ui/ColorSwatches";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import { Baseline, Fill } from "../../shared/ui/icons";
import { preventDefault } from "../../shared/utils";
import { uniformMarkValueRange } from "../format-range";
import { ACTIVE_ITEM_CLASS, MENU_SIDE_OFFSET_PX } from "./constants";
import type { PaletteTarget, ToolbarRange } from "./models";

interface FormatPaletteProps {
  target: PaletteTarget;
  open: boolean;
  onOpenChange: (target: PaletteTarget | null) => void;
  onValue: (target: PaletteTarget, value: string | null) => void;
  palette: readonly string[];
  range: ToolbarRange;
}

function FormatPalette({ target, open, onOpenChange, onValue, palette, range }: FormatPaletteProps) {
  const { t } = useTranslation("editor");
  const { store } = useEditorContext();
  const current = useStore(store, (state) => uniformMarkValueRange(state.blocks, range, target));
  const isText = target === "color";
  const Icon = isText ? Baseline : Fill;
  const title = isText ? t("formatToolbar.color.text") : t("formatToolbar.color.highlight");
  const label = isText ? t("formatToolbar.palette.text") : t("formatToolbar.palette.highlight");
  const chip = current === "mixed" || current === "" ? null : current;
  const active = chip !== null;
  const changeOpen = (next: boolean) => onOpenChange(next ? target : null);
  const select = (value: string | null) => {
    onOpenChange(null);
    if (value !== current) onValue(target, value);
  };
  const reset = () => select(null);

  return (
    <Popover modal={false} open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          data-target={target}
          title={title}
          aria-label={title}
          aria-pressed={active}
          className={cn("gap-1", active && ACTIVE_ITEM_CLASS)}
        >
          <Icon className="size-4" />
          <ColorChip value={chip} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={MENU_SIDE_OFFSET_PX}
        data-slot="docblocks/format-palette"
        aria-label={title}
        className="w-auto p-2"
        onMouseDown={preventDefault}
        onPointerDownOutside={preventDefault}
        onFocusOutside={preventDefault}
      >
        <ColorSwatches
          colors={palette}
          current={chip}
          onSelect={select}
          label={label}
          allowNone
          noneActive={current === null}
          onSelectNone={reset}
          noneAsCross
        />
      </PopoverContent>
    </Popover>
  );
}

export { FormatPalette };
export type { FormatPaletteProps };
