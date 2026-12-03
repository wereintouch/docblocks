/** The row-link cell's picker: the ref table's rows over the search (the
 *  client-side filter over the loaded page). */
import { useTranslation } from "react-i18next";

import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Input";
import { Popover, PopoverContent, PopoverTrigger } from "../../../shared/ui/Popover";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { PICKER_SIDE_OFFSET_PX } from "../constants";
import { PickerSkeleton } from "./PickerSkeleton";

interface RowLinkPickerProps {
  /** The ref table's row ids (the picker's list). */
  rowIds: string[];
  /** The row displays (rowId → the display text; the join stands in the
   *  consumer backend). */
  displays: Record<string, string>;
  /** The current value (the row id or the empty stand). */
  current: string;
  /** The ref table's first load: the trigger stands a skeleton instead of
   *  the raw row id. */
  loading?: boolean;
  /** The session stand (the grid's edit session). */
  open: boolean;
  onPick: (rowId: string) => void;
  onClear: () => void;
  onEditEnd: () => void;
}
/** The picker's list (the search + the rows): the component stands
 *  inside the popover content, so the search draft resets on the close
 *  (the content unmounts). */
function RowLinkPickerList({
  rowIds,
  displays,
  onPick,
  onClear,
  onEditEnd,
  loading = false,
}: Omit<RowLinkPickerProps, "current" | "open">) {
  const { t } = useTranslation("database");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // The picker's press stands the edit end (the clear's entry, the row's
  // pick, the popover's close).
  const onClearPress = () => {
    onClear();
    onEditEnd();
  };
  const pickRow = (rowId: string) => () => {
    onPick(rowId);
    onEditEnd();
  };

  const filtered =
    needle === ""
      ? rowIds
      : rowIds.filter(
          (rowId) => (displays[rowId] ?? rowId).toLowerCase().includes(needle) || rowId.toLowerCase().includes(needle)
        );
  const onQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value);

  // The first load stands the skeleton list (the raw row ids never render).
  if (loading) return <PickerSkeleton />;

  return (
    <div className="flex flex-col gap-2">
      <Input
        size="sm"
        type="search"
        data-slot="docblocks/database-row-picker-search"
        autoFocus
        placeholder={t("picker.searchRows")}
        className="h-7 cursor-text text-xs focus:bg-muted/40"
        value={query}
        onChange={onQueryChange}
      />
      <div className="max-h-48 overflow-y-auto">
        <Button
          data-slot="docblocks/database-row-picker-clear"
          variant="ghost"
          size="sm"
          className="
            w-full cursor-pointer justify-start rounded-sm px-2 py-1.5 text-sm font-normal text-muted-foreground
          "
          onClick={onClearPress}
        >
          —
        </Button>
        {filtered.map((rowId) => (
          <Button
            key={rowId}
            data-slot="docblocks/database-row-picker-row"
            data-row-id={rowId}
            variant="ghost"
            size="sm"
            className="
              w-full cursor-pointer justify-start truncate rounded-sm px-2 py-1.5 text-sm font-normal text-foreground
            "
            onClick={pickRow(rowId)}
          >
            {displays[rowId] ?? rowId}
          </Button>
        ))}
      </div>
    </div>
  );
}
/**
 * The row-link cell's picker: the ref table's rows over the search (the
 * client-side filter over the loaded page). The pick commits the row id
 * (one `updateRow`); the `—` entry clears the link.
 */
function RowLinkPicker({
  rowIds,
  displays,
  current,
  loading = false,
  open,
  onPick,
  onClear,
  onEditEnd,
}: RowLinkPickerProps) {
  const onOpenChange = (isOpen: boolean) => {
    if (!isOpen) onEditEnd();
  };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <span
          data-slot="docblocks/database-row-picker-trigger"
          className="pointer-events-none block w-full px-1 text-(length:--docblocks-font-size)"
        >
          {current === "" ? null : loading ? (
            <Skeleton data-slot="docblocks/database-ref-cell-loading" className="h-4 w-24" />
          ) : (
            <span className="line-clamp-1">{displays[current] ?? current}</span>
          )}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={PICKER_SIDE_OFFSET_PX}
        data-slot="docblocks/database-row-picker"
        className="w-60 p-2"
      >
        <RowLinkPickerList
          rowIds={rowIds}
          displays={displays}
          loading={loading}
          onPick={onPick}
          onClear={onClear}
          onEditEnd={onEditEnd}
        />
      </PopoverContent>
    </Popover>
  );
}

export { RowLinkPicker, RowLinkPickerList };
