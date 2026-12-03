/** The grid's row-height control: the toolbar's button + the preset menu
 *  (normal / medium / large — the text cells wrap over one / two / four
 *  lines). The pick commits immediately: one view-attr write (the block's
 *  `rowHeight` attr / the standalone's view patch), one undo step. The
 *  checkmark marks the active preset. */
import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui/Button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../shared/ui/DropdownMenu";
import type { DatabaseRowHeight } from "./row-height";

const ROW_HEIGHT_PRESETS: DatabaseRowHeight[] = ["normal", "medium", "large"];

function GridRowHeightMenu({
  rowHeight,
  onViewChange,
}: {
  rowHeight: DatabaseRowHeight;
  onViewChange: (patch: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation("database");
  const pick = (value: DatabaseRowHeight) => {
    if (value === rowHeight) return;
    onViewChange({ rowHeight: value });
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          data-slot="docblocks/database-row-height"
          variant="outline"
          size="sm"
          data-active={rowHeight !== "normal" ? "true" : undefined}
          aria-label={t("rowHeight.button")}
        >
          {t("rowHeight.button")}
          {rowHeight !== "normal" ? " •" : ""}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        {ROW_HEIGHT_PRESETS.map((preset) => (
          <DropdownMenuCheckboxItem
            key={preset}
            data-slot="docblocks/database-row-height-option"
            data-value={preset}
            checked={rowHeight === preset}
            onCheckedChange={() => pick(preset)}
          >
            {t(`rowHeight.${preset}`)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export { GridRowHeightMenu };
