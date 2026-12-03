/**
 * The filter's multi-value ref picker (the enum / the row-link `in` / `not
 * in`): the chips of the selected labels on the trigger and the shared
 * option list's checkboxes in the popover — the wire value is the array of
 * the option / row ids. The empty selection stands the no-value stand
 * (`undefined`).
 */
import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { OptionPickerList, RefValueChips } from "../grid/cells";
import type { RefOption } from "../grid/cells";
import type { RefTableData } from "../grid/use-ref-tables";
import { FilterTrigger } from "./FilterTrigger";

interface FilterRefMultiValueProps {
  kind: "enum" | "row-link";
  /** The selected ids (the wire's array). */
  values: string[];
  /** The ref table's data (the option / row labels); the first load stands
   *  the chips' skeletons. */
  refTable?: RefTableData;
  onChange: (value: unknown) => void;
}

function FilterRefMultiValue({ kind, values, refTable, onChange }: FilterRefMultiValueProps) {
  const [open, setOpen] = useState(false);
  const loading = refTable?.loading === true;
  const rowIds = refTable?.rowIds ?? [];
  const displays = refTable?.displays ?? {};
  const options: RefOption[] = rowIds.map((rowId) => {
    const color = refTable?.colors[rowId];
    return { value: rowId, label: displays[rowId] ?? rowId, ...(color === undefined ? {} : { color }) };
  });
  const close = () => setOpen(false);
  const noPick = () => undefined;
  const toggle = (rowId: string) => {
    const next = values.includes(rowId) ? values.filter((value) => value !== rowId) : [...values, rowId];
    onChange(next.length === 0 ? undefined : next);
  };
  const trigger = values.length === 0 ? null : <RefValueChips values={values} options={options} loading={loading} />;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterTrigger
          data-slot="docblocks/filter-value"
          data-value-kind={kind}
          data-value={loading ? undefined : values.join(",")}
          data-empty={values.length === 0 ? true : undefined}
          className="min-w-0 flex-1 justify-start data-[empty=true]:text-muted-foreground"
        >
          {trigger ?? "—"}
        </FilterTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-2">
        <OptionPickerList
          options={options}
          multi
          values={values}
          loading={loading}
          onPick={noPick}
          onToggle={toggle}
          onEditEnd={close}
        />
      </PopoverContent>
    </Popover>
  );
}

export { FilterRefMultiValue };
export type { FilterRefMultiValueProps };
