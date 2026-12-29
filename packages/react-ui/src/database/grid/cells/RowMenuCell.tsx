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
import { Ellipsis, Expand } from "../../../shared/ui/icons";

const ROW_ACTION = `
  pointer-events-none h-6 w-1/2 max-w-6 cursor-pointer rounded-(--docblocks-radius) opacity-0 transition-none
  group-data-row-hover/row-menu:pointer-events-auto group-data-row-hover/row-menu:opacity-100
  focus-visible:pointer-events-auto focus-visible:opacity-100
  data-[state=open]:pointer-events-auto data-[state=open]:opacity-100
`;

interface RowMenuCellProps {
  readOnly?: boolean;
  onExpand?: (id: string) => void;
  rowId: string;
  rowMenu: string | null;
  setRowMenu: (value: string | null) => void;
  sorted?: boolean;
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
  readOnly,
  onExpand,
  rowId,
  rowMenu,
  setRowMenu,
  sorted = false,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onRemove,
  lastRow,
  filterPending,
}: RowMenuCellProps) {
  const { t } = useTranslation("database");
  const onRowMenuChange = (open: boolean) => setRowMenu(open ? rowId : null);
  const expand = () => onExpand?.(rowId);

  return (
    <div
      data-slot="docblocks/database-row-menu"
      data-row-id={rowId}
      data-filter-pending={filterPending ? "true" : undefined}
      // The trailing rail stands pinned to the scroller's right edge: the
      // columns scroll under it (the opaque card fill hides them).
      className={cn(
        `
          group/row-menu sticky right-0 z-10 flex w-10 items-center justify-center
          border-l-(length:--docblocks-table-border-width) border-(--docblocks-table-border-color) bg-card
        `,
        !lastRow && "border-b-(length:--docblocks-table-border-width)",
        lastRow && "rounded-br-(--docblocks-radius)"
      )}
    >
      {onExpand && (
        <Button
          data-slot="docblocks/database-row-expand"
          size="icon"
          variant="ghost"
          aria-label={t("databaseBoard:rowDetails")}
          title={t("databaseBoard:rowDetails")}
          className={cn(ROW_ACTION, "bg-card dark:hover:bg-accent")}
          onClick={expand}
        >
          <Expand className="size-4" />
        </Button>
      )}
      {!readOnly && (
        <DropdownMenu modal={false} open={rowMenu === rowId} onOpenChange={onRowMenuChange}>
          <DropdownMenuTrigger asChild>
            <Button
              data-slot="docblocks/database-row-menu-trigger"
              variant="ghost"
              size="icon"
              aria-label={t("table:handle.rowMenu")}
              className={cn(ROW_ACTION, "text-(--docblocks-placeholder-color) hover:text-(--docblocks-text-color)")}
            >
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-32">
            {!sorted && (
              <>
                <DropdownMenuItem disabled={!canMoveUp} onClick={onMoveUp}>
                  {t("row.moveUp")}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!canMoveDown} onClick={onMoveDown}>
                  {t("row.moveDown")}
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem data-destructive onClick={onRemove}>
              {t("row.delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export { RowMenuCell };
