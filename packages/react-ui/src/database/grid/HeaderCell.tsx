/** The grid's header cell (the column's name + the press menu + the
 * right-edge resize seam). */
import { useTranslation } from "react-i18next";

import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { Button } from "../../shared/ui/Button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../shared/ui/DropdownMenu";
import { InlineEditInput } from "../../shared/ui/InlineEditInput";
import { Separator } from "../../shared/ui/Separator";
import { cn } from "../../shared/ui/cn";
import { Ellipsis } from "../../shared/ui/icons";
import type { BridgeColumn } from "../bridge";
import { columnTypeIcon } from "./column-type-icon";
import { GRID_DRAG_TRANSITION, PICKER_SIDE_OFFSET_PX } from "./constants";
import { columnDisplayName } from "./system-columns";

interface HeaderCellProps {
  /** The read-only stand renders the column label without editing affordances. */
  readOnly?: boolean;
  /** The double-click's reset commit (the default height's return) — the
   *  editable's stand only; the menu's / the seam's double click stands
   *  the propagation's stop (the controls' own gestures). */
  onDoubleClickReset?: () => void;
  column: BridgeColumn;
  colIndex: number;
  first: boolean;
  /** The frozen group's stand (the sticky left's stand). */
  frozen?: boolean;
  /** The frozen cell's sticky left offset (px — the preceding frozen
   *  columns' cumulative width). */
  frozenLeft?: number;
  /** The frozen group's last cell (the separator shadow's stand). */
  frozenEnd?: boolean;
  /** The horizontal overflow's stand (the separator shadow's gate). */
  frozenShadow?: boolean;
  resizing: boolean;
  dragDx: number;
  /** A stationary column of an in-flight drag (the parting shift's transition). */
  dragShifted: boolean;
  menuOpen: boolean;
  onMenuChange: (open: boolean) => void;
  onRename: (name: string) => void;
  /** The enum's options' edit (the form's edit mode's open — the enum's
   *  columns only; the absent stand stands no menu entry). */
  onEditOptions?: () => void;
  onHide: () => void;
  onShow: () => void;
  onDelete: () => void;
  hidden: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizePointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizePointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizePointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizePointerCancel: () => void;
}
/** The header cell (the column's name; the press-drag stands the column
 *  drag, the Ellipsis's press stands the menu). The right-edge seam resizes
 *  the column (the table block's seam idiom: the 6 px strip, the 50 px
 *  floor, the live preview, the one `updateBlock` on the release). The menu
 *  content: the rename's line (the `InlineEditInput`'s contract — the
 *  mount's focus + the select-all over the rename's replace, the reseed
 *  over an open edit (a pristine field stands the live column's name — a
 *  peer's rename, the own commit's settle — a typed draft stands until the
 *  next open), the commit over the Enter / the blur (one write — the
 *  committed-once's guard), the Escape's cancel without a write; the
 *  empty / the unchanged's trimmed stand the no-write), the type line
 *  (read-only), and the show / hide / delete items. */
function HeaderCell({
  readOnly = false,
  onDoubleClickReset,
  column,
  colIndex,
  first,
  frozen = false,
  frozenLeft,
  frozenEnd = false,
  frozenShadow = false,
  resizing,
  dragDx,
  dragShifted,
  menuOpen,
  onMenuChange,
  onRename,
  onEditOptions,
  onHide,
  onShow,
  onDelete,
  hidden,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onResizePointerDown,
  onResizePointerMove,
  onResizePointerUp,
  onResizePointerCancel,
}: HeaderCellProps) {
  const { t } = useTranslation("database");
  // The system column's stand (the consumer's id / created / updated): the
  // definition stands read-only (the rename / the delete / the type change
  // are the consumer's), the column stands pinned last (no drag).
  const isSystem = column.system !== undefined;
  // The header's label (the system column's stands the package's localized
  // label — the consumer's wire name is the schema's identity).
  const label = columnDisplayName(column, t);
  // The header's name stands next to the type's icon (the uniform gap over
  // all the column's types — the align's stand is the value's, the header's
  // label stands off the icon, not the value's edge).
  // The type's mark (the type's icon set — the header's name-line's left
  // stand; a separate element, never part of the rename's input).
  const ColumnIcon = columnTypeIcon(column.type, column.refKind, column.refMany);
  // The in-flight drag's live stand (the parting preview / the dragged
  // column's own shift). The frozen cell keeps its sticky position (the
  // transform applies over it); the unfrozen cell takes the relative
  // position for the transform.
  const dragTransform: CSSProperties | null =
    dragDx !== 0
      ? {
          transform: `translateX(${dragDx}px)`,
          transition: dragShifted ? GRID_DRAG_TRANSITION : undefined,
        }
      : null;
  const commitRename = (value: string): void => {
    const trimmed = value.trim();
    // The no-op's stand: the empty's / the unchanged's no-write (the write's
    // async tail — the settle's reseed — stands the field's value).
    if (trimmed === "" || trimmed === column.name) return;
    onRename(trimmed);
  };
  // The interactive children's double click's stop (the menu's / the seam's
  // own gestures stand over the row's reset's gesture).
  const stopDoubleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    event.stopPropagation();
  };
  // The menu's item picks (the menu closes on the press — the column's
  // action follows).
  const onEditOptionsPress = () => {
    if (onEditOptions === undefined) return; // the stand's absence
    onMenuChange(false);
    onEditOptions();
  };
  const onDeletePress = () => {
    onMenuChange(false);
    onDelete();
  };

  return (
    <div
      data-slot="docblocks/database-header-cell"
      data-column-id={column.id}
      // The header row's explicit placement: the row's resize strip spans
      // every track of the same row, so the header cells never stand the
      // auto-placement's flow (the data rows fill from the next row).
      style={{
        gridRow: 1,
        gridColumn: colIndex + 1,
        ...(frozen && frozenLeft !== undefined ? { position: "sticky" as const, left: frozenLeft, zIndex: 11 } : {}),
        ...(dragTransform !== null
          ? {
              ...dragTransform,
              position: frozen ? undefined : ("relative" as const),
              zIndex: dragShifted ? undefined : 20,
            }
          : {}),
        ...(frozenEnd && frozenShadow ? { boxShadow: "var(--docblocks-database-frozen-shadow)" } : {}),
      }}
      className={cn(
        `
          relative flex min-w-0 items-center gap-1 border-b-(length:--docblocks-table-border-width)
          border-(--docblocks-table-border-color) bg-muted/40 px-2 py-1 select-none
        `,
        frozen && "bg-muted",
        !readOnly && !isSystem && "cursor-grab active:cursor-grabbing",
        first && "rounded-tl-(--docblocks-radius)",
        !first && "border-l-(length:--docblocks-table-border-width)"
      )}
      onPointerDown={readOnly || isSystem ? undefined : onPointerDown}
      onPointerMove={readOnly || isSystem ? undefined : onPointerMove}
      onPointerUp={readOnly || isSystem ? undefined : onPointerUp}
      onDoubleClick={onDoubleClickReset}
    >
      <ColumnIcon className="size-4 shrink-0 text-muted-foreground" />
      {/* The single-line's ellipsis / the stretch's wrap stand the
          structural rule (the grid root's `data-header-wrap`'s key over the
          shipped CSS); the `max-h-full`'s clip stands the lines' stand past
          the row's height (the stretch's under-height's clip). */}
      <span
        data-slot="docblocks/database-header-name"
        className={`
          max-h-full min-w-0 flex-1 overflow-hidden px-1 text-(length:--docblocks-font-size)
          font-(--docblocks-heading-font-weight)
        `}
      >
        {label}
      </span>
      {!readOnly && (
        <div className="ml-auto flex shrink-0 items-center" onDoubleClick={stopDoubleClick}>
          <DropdownMenu modal={false} open={menuOpen} onOpenChange={onMenuChange}>
            <DropdownMenuTrigger asChild>
              <Button
                data-slot="docblocks/database-column-menu"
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
            <DropdownMenuContent
              align="start"
              sideOffset={PICKER_SIDE_OFFSET_PX}
              className="flex w-52 flex-col gap-2 p-2"
            >
              <div className="flex flex-col gap-1">
                {isSystem ? (
                  // The system column's name stands read-only (the consumer's
                  // schema owns the definition — no rename, no delete, no
                  // type change).
                  <span data-slot="docblocks/database-system-name" className="px-2 py-1 text-sm text-foreground">
                    {label}
                  </span>
                ) : (
                  <InlineEditInput
                    size="sm"
                    initial={column.name}
                    selectOnMount
                    ariaLabel={t("rename.aria", { name: column.name })}
                    slot="docblocks/database-rename-input"
                    className="border-0 bg-muted/60 px-2 py-1 text-foreground select-text focus:bg-muted"
                    onCommit={commitRename}
                    onCancel={() => onMenuChange(false)}
                  />
                )}
                <span
                  data-slot="docblocks/database-column-type"
                  className="flex items-center gap-1 px-1.5 text-xs text-muted-foreground"
                >
                  <ColumnIcon className="size-3.5 shrink-0" />
                  {column.type}
                </span>
              </div>
              <Separator />
              {onEditOptions !== undefined && !isSystem && (
                <DropdownMenuItem data-slot="docblocks/database-column-edit-options" onClick={onEditOptionsPress}>
                  {t("header.editOptions")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={hidden ? onShow : onHide}>
                {hidden ? t("header.show") : t("header.hide")}
              </DropdownMenuItem>
              {!isSystem && (
                <DropdownMenuItem data-destructive onClick={onDeletePress}>
                  {t("header.delete")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {!readOnly && (
        <div
          data-slot="docblocks/database-col-resize"
          data-index={colIndex}
          onDoubleClick={stopDoubleClick}
          className={cn(
            // The strip stands centered on the cell's right edge (the 3 px
            // over each side): the seam's line is the hit zone's middle, so
            // the pointer over the border stands the stable col-resize.
            `
              absolute top-0 -right-0.75 z-10 h-full w-1.5 cursor-col-resize opacity-0 transition-opacity
              hover:opacity-100
            `,
            resizing && "opacity-100"
          )}
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onResizePointerUp}
          onPointerCancel={onResizePointerCancel}
        >
          <div
            data-slot="docblocks/database-col-resize-line"
            className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded bg-(--muted-foreground)"
          />
        </div>
      )}
    </div>
  );
}

export { HeaderCell };
