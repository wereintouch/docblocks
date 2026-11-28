/**
 * The column picker: the popover's column list over the selected column —
 * the filter's condition field and the sort's key share it. The trigger
 * stands the selected column's name (a long name truncates, never a row
 * overflow), the list stands the offered columns in their order with the
 * active one marked. The pick commits the column; the caller owns the
 * semantics (the filter resets the operator and the value, the sort keeps
 * its direction).
 */
import { useState } from "react";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import type { BridgeColumn } from "../bridge";
import { FilterTrigger } from "../filter-builder/FilterTrigger";

interface ColumnPickerProps {
  /** The offered columns (the list's order; the selected one must stand
   *  in it). */
  columns: BridgeColumn[];
  /** The selected column's id. */
  value: string;
  onPick: (column: BridgeColumn) => void;
  /** The trigger's data-slot (the caller's structural hook). */
  slot: string;
  /** The options' data-slot. */
  optionSlot: string;
  className?: string;
}

function ColumnPicker({ columns, value, onPick, slot, optionSlot, className }: ColumnPickerProps) {
  const [open, setOpen] = useState(false);
  const active = columns.find((column) => column.id === value);
  const pick = (column: BridgeColumn) => () => {
    setOpen(false);
    onPick(column);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterTrigger
          data-slot={slot}
          data-column-id={value}
          title={active?.name}
          className={cn("min-w-0 justify-start", className)}
        >
          {active?.name ?? value}
        </FilterTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 gap-0.5 p-1.5">
        {columns.map((column) => (
          <Button
            key={column.id}
            type="button"
            variant="ghost"
            size="sm"
            data-slot={optionSlot}
            data-column-id={column.id}
            data-active={column.id === value ? "true" : undefined}
            className={cn(
              "w-full cursor-pointer justify-start rounded-md px-2 py-1.5 font-normal",
              column.id === value && "bg-muted"
            )}
            onClick={pick(column)}
          >
            <span className="min-w-0 truncate">{column.name}</span>
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export { ColumnPicker };
