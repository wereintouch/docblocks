import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";

import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import { Button } from "../../shared/ui/Button";
import { Checkbox } from "../../shared/ui/Checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import { GripVertical, Pin, PinOff } from "../../shared/ui/icons";
import type { BridgeColumn } from "../bridge";
import { columnDisplayName } from "./system-columns";
import {
  frozenColumnIds,
  normalizeColumnOrder,
  pinColumn,
  pointerYOf,
  reorderItems,
  unpinColumn,
  visibleColumns,
} from "./utils";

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

interface ColumnRowProps {
  column: BridgeColumn;
  hidden: boolean;
  hideDisabled: boolean;
  /** The system column's stand in the unfrozen list: the order's move /
   *  drag are off (the tail is pinned). Inside the frozen group every
   *  column moves. */
  pinned: boolean;
  /** The row stands in the frozen list (the unpin action's stand). */
  frozen: boolean;
  onToggle: (columnId: string) => void;
  onPinToggle: (columnId: string) => void;
  onMove: (columnId: string, delta: number) => void;
  onDragEnd: (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => void;
}

function ColumnRow({
  column,
  hidden,
  hideDisabled,
  pinned,
  frozen,
  onToggle,
  onPinToggle,
  onMove,
  onDragEnd,
}: ColumnRowProps) {
  const { t } = useTranslation("database");
  const label = columnDisplayName(column, t);
  const dragControls = useDragControls();
  const onGripPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (pinned || event.button !== 0) return;
    dragControls.start(event);
  };
  const onGripKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (pinned) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    onMove(column.id, event.key === "ArrowUp" ? -1 : 1);
  };
  const onVisibilityChange = () => onToggle(column.id);
  // The release's commit input (the pointer's true's release position's
  // stand over the drag's tracked position's stand — the framer's rAF's
  // tick lags over the slow engine's input's batching).
  const onReorderEnd = (event: PointerEvent | MouseEvent | TouchEvent) => onDragEnd(column.id, event);

  return (
    <Reorder.Item
      as="div"
      value={column.id}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onReorderEnd}
      className="flex items-center gap-1 rounded-sm px-1 py-0.5 text-sm"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/database-column-move"
        data-column-id={column.id}
        data-pinned={pinned ? "true" : undefined}
        aria-label={t("columns.move", { name: label })}
        aria-disabled={pinned ? true : undefined}
        disabled={pinned}
        className={cn(
          "size-6 shrink-0 text-muted-foreground",
          pinned ? "cursor-default opacity-40" : "cursor-grab active:cursor-grabbing"
        )}
        onPointerDown={onGripPointerDown}
        onKeyDown={onGripKeyDown}
      >
        <GripVertical className="size-3.5" />
      </Button>
      <span className={cn("min-w-0 flex-1 truncate px-1", hidden && "text-muted-foreground")}>{label}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/database-column-pin"
        data-column-id={column.id}
        data-pinned={frozen ? "true" : undefined}
        aria-label={frozen ? t("columns.unpin", { name: label }) : t("columns.pin", { name: label })}
        title={frozen ? t("columns.unpin", { name: label }) : t("columns.pin", { name: label })}
        className="size-6 shrink-0 text-muted-foreground"
        onClick={() => onPinToggle(column.id)}
      >
        {frozen ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
      </Button>
      <Checkbox
        data-slot="docblocks/database-column-visibility"
        data-column-id={column.id}
        aria-label={t("columns.visibility", { name: label })}
        checked={!hidden}
        disabled={hideDisabled}
        onCheckedChange={onVisibilityChange}
      />
    </Reorder.Item>
  );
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
  const [open, setOpen] = useState(false);
  const [draftFrozen, setDraftFrozen] = useState<string[] | null>(null);
  const [draftUnfrozen, setDraftUnfrozen] = useState<string[] | null>(null);
  const frozenRef = useRef<HTMLDivElement | null>(null);
  const unfrozenRef = useRef<HTMLDivElement | null>(null);

  const fullOrder = normalizeColumnOrder(columns, columnOrder);
  const frozenIds = frozenColumnIds(columns, frozenColumns);
  const frozenSet = new Set(frozenIds);
  const unfrozenOrder = fullOrder.filter((id) => !frozenSet.has(id));
  const frozenOrder = draftFrozen ?? frozenIds;
  const unfrozenDraft = draftUnfrozen ?? unfrozenOrder;

  const hidden = new Set(hiddenColumns ?? []);
  const hiddenCount = columns.filter((column) => hidden.has(column.id)).length;
  const visibleCount = columns.length - hiddenCount;

  const onOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setDraftFrozen(null);
      setDraftUnfrozen(null);
    }
  };

  const rebaseWidths = (before: BridgeColumn[], after: BridgeColumn[], columnId: string): number[] | undefined => {
    if (columnWidths === undefined) return undefined;
    const fromIndex = before.findIndex((column) => column.id === columnId);
    const toIndex = after.findIndex((column) => column.id === columnId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return columnWidths;
    return reorderItems(columnWidths, fromIndex, toIndex);
  };

  // The frozen group's reorder: only the `frozenColumns` list changes (the
  // `columnOrder` keeps the frozen ids — the visual order overrides them).
  const commitFrozenOrder = (columnId: string, nextFrozen: string[]) => {
    const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
    const after = visibleColumns(columns, columnOrder, hiddenColumns, nextFrozen);
    onViewChange({
      frozenColumns: nextFrozen,
      ...(rebaseWidths(before, after, columnId) !== undefined
        ? { columnWidths: rebaseWidths(before, after, columnId) }
        : {}),
    });
    setDraftFrozen(nextFrozen);
  };

  // The unfrozen group's reorder: the full order commits (the system tail
  // re-pins), the frozen ids keep their column-order slots (the visual
  // order overrides them anyway).
  const commitUnfrozenOrder = (columnId: string, nextUnfrozen: string[]) => {
    const nextColumnOrder = normalizeColumnOrder(columns, [...nextUnfrozen, ...frozenIds]);
    const before = visibleColumns(columns, columnOrder, hiddenColumns, frozenColumns);
    const after = visibleColumns(columns, nextColumnOrder, hiddenColumns, frozenColumns);
    onViewChange({
      columnOrder: nextColumnOrder,
      ...(rebaseWidths(before, after, columnId) !== undefined
        ? { columnWidths: rebaseWidths(before, after, columnId) }
        : {}),
    });
    setDraftUnfrozen(nextUnfrozen);
  };

  // The release's commit (the pointer's true's release position's stand):
  // the rows' midpoints' hit test over the current display's order.
  const commitAtPointer = (
    columnId: string,
    clientY: number,
    groupRef: { current: HTMLDivElement | null },
    order: string[],
    frozen: boolean
  ): void => {
    const group = groupRef.current;
    if (group === null) return;
    const rows = Array.from(group.children).filter((row): row is HTMLElement => row instanceof HTMLElement);
    const displayed = rows
      .map((row) =>
        row.querySelector<HTMLElement>("[data-slot='docblocks/database-column-move']")?.getAttribute("data-column-id")
      )
      .filter((id): id is string => id !== null);
    if (displayed.length === 0 || displayed.includes(columnId) === false) return;
    const others = displayed.filter((id) => id !== columnId);
    let insertAt = 0;
    for (const row of rows) {
      const id = row
        .querySelector<HTMLElement>("[data-slot='docblocks/database-column-move']")
        ?.getAttribute("data-column-id");
      if (id === null || id === columnId) continue;
      const rect = row.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) insertAt += 1;
    }
    const userCount = order.filter((id) => columns.find((column) => column.id === id)?.system === undefined).length;
    const bounded = frozen ? insertAt : Math.max(0, Math.min(insertAt, userCount - 1));
    const newOrder = [...others.slice(0, bounded), columnId, ...others.slice(bounded)];
    if (newOrder.every((id, index) => order[index] === id)) {
      if (frozen) setDraftFrozen(null);
      else setDraftUnfrozen(null);
      return;
    }
    if (frozen) commitFrozenOrder(columnId, newOrder);
    else commitUnfrozenOrder(columnId, newOrder);
  };

  const onDragEndFrozen = (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => {
    const pointerY = pointerYOf(event);
    if (pointerY === null) {
      setDraftFrozen(null);
      return;
    }
    commitAtPointer(columnId, pointerY, frozenRef, frozenOrder, true);
  };
  const onDragEndUnfrozen = (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => {
    const pointerY = pointerYOf(event);
    if (pointerY === null) {
      setDraftUnfrozen(null);
      return;
    }
    commitAtPointer(columnId, pointerY, unfrozenRef, unfrozenDraft, false);
  };

  const onMoveFrozen = (columnId: string, delta: number) => {
    const fromIndex = frozenOrder.indexOf(columnId);
    const toIndex = fromIndex + delta;
    if (fromIndex < 0 || toIndex < 0 || toIndex >= frozenOrder.length) return;
    commitFrozenOrder(columnId, reorderItems(frozenOrder, fromIndex, toIndex));
  };
  const onMoveUnfrozen = (columnId: string, delta: number) => {
    const fromIndex = unfrozenDraft.indexOf(columnId);
    const userCount = unfrozenDraft.filter(
      (id) => columns.find((column) => column.id === id)?.system === undefined
    ).length;
    const toIndex = Math.min(fromIndex + delta, userCount - 1);
    if (fromIndex < 0 || fromIndex >= userCount || toIndex < 0 || toIndex >= unfrozenDraft.length) return;
    commitUnfrozenOrder(columnId, reorderItems(unfrozenDraft, fromIndex, toIndex));
  };

  const onToggle = (columnId: string) => {
    const isHidden = hidden.has(columnId);
    if (!isHidden && visibleCount === 1) return;
    const nextHidden = isHidden ? [...hidden].filter((id) => id !== columnId) : [...hidden, columnId];
    onViewChange({ hiddenColumns: nextHidden });
  };

  const onPinToggle = (columnId: string) => {
    if (frozenSet.has(columnId)) {
      const result = unpinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, columnId);
      onViewChange({
        frozenColumns: result.frozenColumns,
        ...(result.columnWidths !== undefined ? { columnWidths: result.columnWidths } : {}),
      });
    } else {
      const result = pinColumn(columns, columnOrder, hiddenColumns, frozenColumns, columnWidths, columnId);
      onViewChange({
        frozenColumns: result.frozenColumns,
        ...(result.columnWidths !== undefined ? { columnWidths: result.columnWidths } : {}),
      });
    }
  };

  const byId = new Map(columns.map((column) => [column.id, column]));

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
              renderGroup(frozenRef, frozenOrder, true, setDraftFrozen, onDragEndFrozen, onMoveFrozen)
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            <span
              data-slot="docblocks/database-columns-unfrozen-title"
              className="px-1 text-xs font-medium text-muted-foreground"
            >
              {t("columns.unfrozen")}
            </span>
            {unfrozenDraft.length === 0 ? (
              <span className="px-1 text-xs text-muted-foreground">{t("columns.empty")}</span>
            ) : (
              renderGroup(unfrozenRef, unfrozenDraft, false, setDraftUnfrozen, onDragEndUnfrozen, onMoveUnfrozen)
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { ColumnManager };
