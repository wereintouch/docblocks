/**
 * The filter's field (the column) picker: the popover's column list over the
 * condition's column. The trigger stands the selected column's name (a long
 * name truncates, never a row overflow), the list stands the table's columns
 * in their schema order with the active one marked. The pick commits the
 * column's id; the row then resets the operator and the value over the new
 * column's annotation.
 */
import { useState } from "react";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { cn } from "../../shared/ui/cn";
import type { BridgeColumn } from "../bridge";
import { FilterTrigger } from "./FilterTrigger";

interface FilterColumnPickerProps {
  /** The columns' catalog (the list's order). */
  columns: BridgeColumn[];
  /** The selected column's id. */
  value: string;
  onPick: (column: BridgeColumn) => void;
}

function FilterColumnPicker({ columns, value, onPick }: FilterColumnPickerProps) {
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
          data-slot="docblocks/filter-column"
          data-column-id={value}
          title={active?.name}
          className="max-w-60 min-w-35 justify-start"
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
            data-slot="docblocks/filter-column-option"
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

export { FilterColumnPicker };
