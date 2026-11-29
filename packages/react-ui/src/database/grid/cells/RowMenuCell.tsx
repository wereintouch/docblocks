/** The grid's row-menu track (the trailing grid column: the move / the
 *  delete row affordances). */
import { useTranslation } from "react-i18next";

import { Button } from "../../../shared/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../shared/ui/DropdownMenu";
import { cn } from "../../../shared/ui/cn";
import { Ellipsis } from "../../../shared/ui/icons";
import type { DatabaseTableRow } from "../../use-database-table";

interface RowMenuCellProps {
  row: DatabaseTableRow;
  rowMenu: string | null;
  setRowMenu: (value: string | null) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  lastRow: boolean;
  filterPending: boolean;
}
/** The row's menu track (the trailing grid column). */
function RowMenuCell({
  row,
  rowMenu,
  setRowMenu,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onRemove,
  lastRow,
  filterPending,
}: RowMenuCellProps) {
  const { t } = useTranslation("database");
  const onRowMenuChange = (open: boolean) => setRowMenu(open ? row.rowId : null);

  return (
    <div
      data-slot="docblocks/database-row-menu"
      data-row-id={row.rowId}
      data-filter-pending={filterPending ? "true" : undefined}
      // The trailing rail stands pinned to the scroller's right edge: the
      // columns scroll under it (the opaque card fill hides them).
      className={cn(
        `
          sticky right-0 z-10 flex w-10 items-center justify-center border-l-(length:--docblocks-table-border-width)
          border-(--docblocks-table-border-color) bg-card
        `,
        !lastRow && "border-b-(length:--docblocks-table-border-width)",
        lastRow && "rounded-br-(--docblocks-radius)"
      )}
    >
      <DropdownMenu modal={false} open={rowMenu === row.rowId} onOpenChange={onRowMenuChange}>
        <DropdownMenuTrigger asChild>
          <Button
            data-slot="docblocks/database-row-menu-trigger"
            variant="ghost"
            size="icon"
            className="
              size-5 cursor-pointer rounded-(--docblocks-radius) p-0.5 text-(--docblocks-placeholder-color)
              hover:bg-transparent hover:text-(--docblocks-text-color)
              dark:hover:bg-transparent
            "
          >
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-32">
          <DropdownMenuItem disabled={!canMoveUp} onClick={onMoveUp}>
            {t("row.moveUp")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canMoveDown} onClick={onMoveDown}>
            {t("row.moveDown")}
          </DropdownMenuItem>
          <DropdownMenuItem data-destructive onClick={onRemove}>
            {t("row.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export { RowMenuCell };
