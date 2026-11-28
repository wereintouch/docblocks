/**
 * The grid's sort control: the toolbar's button + the popover's sort keys.
 * Each key stands a column picker, the direction toggle and the row's
 * remove; the keys are drag-reorderable by the grip (the arrow keys on the
 * grip stand the keyboard's reorder) — the keys' order IS the priority
 * (the first key is the primary one). The draft is local until Apply (one
 * block-attr write / the standalone's view patch); Clear resets the draft
 * to the no-sort state. The button marks the active sort.
 */
import { Reorder, useDragControls } from "framer-motion";
import { useTranslation } from "react-i18next";

import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

import type { DatabaseSortKey } from "docblocks-core";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import { ChevronDown, ChevronUp, ChevronsUpDown, GripVertical, Plus, X } from "../../shared/ui/icons";
import type { BridgeColumn } from "../bridge";
import { ColumnPicker } from "./ColumnPicker";
import { pointerYOf } from "./utils";

interface GridSortMenuProps {
  /** The columns' catalog (the keys' pickers; a system column sorts as
   *  any other — the consumer's backend resolves its value). */
  columns: BridgeColumn[];
  /** The applied sort (the block's view state). */
  sort?: DatabaseSortKey[];
  /** The view's commit (the `sort` attr's write). */
  onViewChange: (patch: Record<string, unknown>) => void;
  /** The bridge's `serverSort` capability gate (the absent capability
   *  stands the control off — a client-side sort over the loaded page
   *  would misrepresent the table). */
  disabled?: boolean;
}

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

/** One sort key: the grip (the drag's stand + the arrow keys), the column
 *  picker, the asc / desc toggle and the remove. */
function SortRow({ entry, options, onPickColumn, onToggleDirection, onRemove, onMove, onDragEnd }: SortRowProps) {
  const { t } = useTranslation("database");
  const dragControls = useDragControls();
  const column = options.find((candidate) => candidate.id === entry.columnId);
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
        aria-label={t("sorting.move", { name: column?.name ?? entry.columnId })}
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

/** The applied sort over the live columns (an unknown column's key drops —
 *  the deleted column's residue; the duplicates drop to the first key). */
function normalizeSort(sort: DatabaseSortKey[] | undefined, columns: BridgeColumn[]): DatabaseSortKey[] {
  const known = new Set(columns.map((column) => column.id));
  const seen = new Set<string>();
  return (sort ?? []).flatMap((key) => {
    if (!known.has(key.columnId) || seen.has(key.columnId)) return [];
    seen.add(key.columnId);
    return [key];
  });
}

function GridSortMenu({ columns, sort, onViewChange, disabled = false }: GridSortMenuProps) {
  const { t } = useTranslation("database");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DatabaseSortKey[] | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const entries = draft ?? normalizeSort(sort, columns);
  const active = (sort ?? []).length > 0;
  const used = new Set(entries.map((entry) => entry.columnId));
  const unused = columns.filter((column) => !used.has(column.id));

  const onOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    // The open re-seeds the draft from the applied sort (a peer's write /
    // the own commit's echo stand the fresh state).
    setDraft(nextOpen ? normalizeSort(sort, columns) : null);
  };
  const setEntries = (next: DatabaseSortKey[]) => setDraft(next);
  const addKey = () => {
    const column = unused[0];
    if (column === undefined) return;
    setEntries([...entries, { columnId: column.id, direction: "asc" }]);
  };
  const pickColumn = (index: number) => (column: BridgeColumn) =>
    setEntries(entries.map((current, at) => (at === index ? { ...current, columnId: column.id } : current)));
  const toggleDirection = (index: number) =>
    setEntries(
      entries.map((current, at) =>
        at === index ? { ...current, direction: current.direction === "asc" ? "desc" : "asc" } : current
      )
    );
  const removeKey = (index: number) => setEntries(entries.filter((_, at) => at !== index));
  const moveKey = (index: number, delta: number) => {
    const target = index + delta;
    if (index < 0 || target < 0 || target >= entries.length) return;
    const next = [...entries];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(target, 0, moved);
    setEntries(next);
  };
  // The framer's reorder's live order (the draft's rebuild — the keys'
  // order is the priority).
  const onReorder = (order: string[]) => {
    const byId = new Map(entries.map((entry) => [entry.columnId, entry]));
    setEntries(order.flatMap((columnId) => byId.get(columnId) ?? []));
  };
  // The drag's release: the pointer's release position's stand (the
  // rows' midpoints' hit test — the columns popover's commit's parity).
  const onDragEnd = (columnId: string, event: PointerEvent | MouseEvent | TouchEvent) => {
    const group = groupRef.current;
    const clientY = pointerYOf(event);
    if (group === null || clientY === null) return;
    const rows = Array.from(group.children).filter((row): row is HTMLElement => row instanceof HTMLElement);
    const others = entries.filter((entry) => entry.columnId !== columnId);
    let insertAt = 0;
    for (const row of rows) {
      const id = row.getAttribute("data-column-id");
      if (id === null || id === columnId) continue;
      const rect = row.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) insertAt += 1;
    }
    const dragged = entries.find((entry) => entry.columnId === columnId);
    if (dragged === undefined) return;
    const next = [...others.slice(0, insertAt), dragged, ...others.slice(insertAt)];
    if (next.every((entry, index) => entry.columnId === entries[index]?.columnId)) return;
    setEntries(next);
  };

  const applySort = () => {
    onViewChange({ sort: entries });
    setOpen(false);
  };
  const clearSort = () => setDraft([]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        {/* The icon button (the bridge's sorting-menu stand): the active
            sort marks the fill; the absent `serverSort` capability stands
            the control off. */}
        <Button
          data-slot="docblocks/database-sort"
          variant="outline"
          size="icon"
          data-active={active ? "true" : undefined}
          aria-label={t("sorting.button")}
          title={t("sorting.button")}
          disabled={disabled || columns.length === 0}
          className={cn("size-8", active && "bg-accent text-accent-foreground")}
        >
          <ChevronsUpDown className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-2.5">
        <div data-slot="docblocks/sort-builder" className="flex flex-col gap-2">
          {entries.length === 0 ? (
            <div data-slot="docblocks/sort-empty" className="text-sm text-muted-foreground">
              {t("sorting.empty")}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              <Reorder.Group
                as="div"
                ref={groupRef}
                axis="y"
                values={entries.map((entry) => entry.columnId)}
                onReorder={onReorder}
                className="flex flex-col gap-1"
              >
                {entries.map((entry, index) => (
                  <SortRow
                    key={entry.columnId}
                    entry={entry}
                    options={[columns.find((column) => column.id === entry.columnId) ?? columns[0]!, ...unused]}
                    onPickColumn={pickColumn(index)}
                    onToggleDirection={() => toggleDirection(index)}
                    onRemove={() => removeKey(index)}
                    onMove={(delta) => moveKey(index, delta)}
                    onDragEnd={(event) => onDragEnd(entry.columnId, event)}
                  />
                ))}
              </Reorder.Group>
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="docblocks/sort-add"
            disabled={unused.length === 0}
            className="self-start"
            onClick={addKey}
          >
            <Plus className="size-3.5" />
            {t("sorting.add")}
          </Button>
          <div
            data-slot="docblocks/sort-footer"
            className={cn("flex items-center gap-2 border-t border-border pt-2.5")}
          >
            <Button data-slot="docblocks/sort-clear" variant="outline" size="sm" onClick={clearSort}>
              {t("common:clear")}
            </Button>
            <Button
              data-slot="docblocks/sort-apply"
              variant="outline"
              size="sm"
              className="bg-accent text-accent-foreground"
              onClick={applySort}
            >
              {t("toolbar.apply")}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export { GridSortMenu };
