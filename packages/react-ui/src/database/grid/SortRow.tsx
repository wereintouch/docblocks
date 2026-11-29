/** One sort key's row: the grip (the drag's stand + the arrow keys), the
 *  column picker, the asc / desc toggle and the remove. */
import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import type { DatabaseSortKey } from "docblocks-core";

import { Button } from "../../shared/ui/Button";
import { ChevronDown, ChevronUp, GripVertical, X } from "../../shared/ui/icons";
import type { BridgeColumn } from "../bridge";
import { ColumnPicker } from "./ColumnPicker";
import { columnDisplayName } from "./system-columns";

interface SortRowProps {
  entry: DatabaseSortKey;
  /** The offered columns (the other keys' columns stand out). */
  options: BridgeColumn[];
  onPickColumn: (column: BridgeColumn) => void;
  onToggleDirection: () => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
  onDragEnd: (event: PointerEvent | MouseEvent | TouchEvent) => void;
}

function SortRow({ entry, options, onPickColumn, onToggleDirection, onRemove, onMove, onDragEnd }: SortRowProps) {
  const { t } = useTranslation("database");
  const dragControls = useDragControls();
  const column = options.find((candidate) => candidate.id === entry.columnId);
  const columnLabel = column === undefined ? entry.columnId : columnDisplayName(column, t);
  const onGripPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    dragControls.start(event);
  };
  const onGripKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    onMove(event.key === "ArrowUp" ? -1 : 1);
  };

  return (
    <Reorder.Item
      as="div"
      value={entry.columnId}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragEnd}
      data-slot="docblocks/sort-row"
      data-column-id={entry.columnId}
      data-direction={entry.direction}
      className="flex items-center gap-1 rounded-sm"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/sort-move"
        data-column-id={entry.columnId}
        aria-label={t("sorting.move", { name: columnLabel })}
        className="size-6 shrink-0 cursor-grab text-muted-foreground active:cursor-grabbing"
        onPointerDown={onGripPointerDown}
        onKeyDown={onGripKeyDown}
      >
        <GripVertical className="size-3.5" />
      </Button>
      <ColumnPicker
        columns={options}
        value={entry.columnId}
        onPick={onPickColumn}
        slot="docblocks/sort-column"
        optionSlot="docblocks/sort-column-option"
        className="flex-1"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/sort-direction"
        data-direction={entry.direction}
        aria-label={entry.direction === "asc" ? t("sorting.asc") : t("sorting.desc")}
        className="size-8 shrink-0"
        onClick={onToggleDirection}
      >
        {entry.direction === "asc" ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/sort-remove"
        aria-label={t("sorting.remove")}
        className="size-8 shrink-0"
        onClick={onRemove}
      >
        <X className="size-3.5" />
      </Button>
    </Reorder.Item>
  );
}

export { SortRow };
export type { SortRowProps };
