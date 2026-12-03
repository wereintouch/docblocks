/** The columns' management popover: the trigger (the hidden columns'
 * count's mark) + the two groups (the frozen's / the unfrozen's lists
 * with the per-column's rows — the grip's / the pin's / the visibility's
 * controls). The groups' session (the drafts' orders, the release's
 * commits, the toggles) stands over `use-column-manager`. */
import { Reorder } from "framer-motion";
import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import type { BridgeColumn } from "../bridge";
import { ColumnRow } from "./ColumnRow";
import { useColumnManager } from "./use-column-manager";

interface ColumnManagerProps {
  columns: BridgeColumn[];
  columnOrder?: string[];
  hiddenColumns?: string[];
  columnWidths?: number[];
  /** The frozen column ids in the pin order (the sticky left group). */
  frozenColumns?: string[];
  triggerClassName?: string;
  onViewChange: (patch: Record<string, unknown>) => void;
}

function ColumnManager({
  columns,
  columnOrder,
  hiddenColumns,
  columnWidths,
  frozenColumns,
  triggerClassName,
  onViewChange,
}: ColumnManagerProps) {
  const { t } = useTranslation("database");
  const {
    open,
    onOpenChange,
    frozenRef,
    unfrozenRef,
    byId,
    frozenOrder,
    unfrozenOrder,
    hidden,
    hiddenCount,
    visibleCount,
    onReorderFrozen,
    onReorderUnfrozen,
    onDragEndFrozen,
    onDragEndUnfrozen,
    onMoveFrozen,
    onMoveUnfrozen,
    onToggle,
    onPinToggle,
  } = useColumnManager({ columns, columnOrder, hiddenColumns, columnWidths, frozenColumns, onViewChange });

  const renderGroup = (
    ref: { current: HTMLDivElement | null },
    order: string[],
    frozen: boolean,
    onReorder: (order: string[]) => void,
    onDragEnd: (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => void,
    onMove: (columnId: string, delta: number) => void
  ) => (
    <Reorder.Group as="div" ref={ref} axis="y" values={order} onReorder={onReorder} className="flex flex-col gap-0.5">
      {order.map((columnId) => {
        const column = byId.get(columnId);
        if (column === undefined) return null;
        return (
          <ColumnRow
            key={column.id}
            column={column}
            hidden={hidden.has(column.id)}
            hideDisabled={!hidden.has(column.id) && visibleCount === 1}
            pinned={!frozen && column.system !== undefined}
            frozen={frozen}
            onToggle={onToggle}
            onPinToggle={onPinToggle}
            onMove={onMove}
            onDragEnd={onDragEnd}
          />
        );
      })}
    </Reorder.Group>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          data-slot="docblocks/database-columns"
          variant="outline"
          size="sm"
          data-active={hiddenCount > 0 ? "true" : undefined}
          data-disabled={columns.length === 0 ? true : undefined}
          disabled={columns.length === 0}
          className={triggerClassName}
        >
          {t("toolbar.columns")}
          {hiddenCount > 0 ? " •" : ""}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-slot="docblocks/database-columns-content"
        aria-label={t("toolbar.columns")}
        align="end"
        className="w-72 p-2"
      >
        <div className="flex max-h-80 scrollbar-thin flex-col gap-2 overflow-y-auto">
          <div className="flex flex-col gap-0.5">
            <span
              data-slot="docblocks/database-columns-frozen-title"
              className="px-1 text-xs font-medium text-muted-foreground"
            >
              {t("columns.frozen")}
            </span>
            {frozenOrder.length === 0 ? (
              <span className="px-1 text-xs text-muted-foreground">{t("columns.empty")}</span>
            ) : (
              renderGroup(frozenRef, frozenOrder, true, onReorderFrozen, onDragEndFrozen, onMoveFrozen)
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            <span
              data-slot="docblocks/database-columns-unfrozen-title"
              className="px-1 text-xs font-medium text-muted-foreground"
            >
              {t("columns.unfrozen")}
            </span>
            {unfrozenOrder.length === 0 ? (
              <span className="px-1 text-xs text-muted-foreground">{t("columns.empty")}</span>
            ) : (
              renderGroup(unfrozenRef, unfrozenOrder, false, onReorderUnfrozen, onDragEndUnfrozen, onMoveUnfrozen)
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { ColumnManager };
