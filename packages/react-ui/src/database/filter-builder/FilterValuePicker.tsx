/**
 * The filter's value picker over the column's kind: the enum's options and
 * the row-link's rows stand the cell editor's pickers (the search's row, the
 * clear's entry, the display labels over the wire's ids), and the boolean
 * stands exactly two options — a boolean cell is never null, so the list
 * carries no empty's entry. A number / text / date / datetime value keeps
 * its input / picker in `ValueInput`.
 */
import { useTranslation } from "react-i18next";

import { useContext, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";
import { Skeleton } from "../../shared/ui/Skeleton";
import { cn } from "../../shared/ui/cn";
import { OptionPickerList, RowLinkPickerList, UserPicker } from "../grid/cells";
import type { RefOption } from "../grid/cells";
import { GridMentionContext } from "../grid/mention-context";
import type { RefTableData } from "../grid/use-ref-tables";
import { FilterTrigger } from "./FilterTrigger";

/** The boolean's option identifiers (the display stands the locale's label,
 *  the commit stands the boolean itself — the wire's strict comparison). */
const BOOLEAN_OPTION_VALUES = ["true", "false"] as const;

/** The boolean's display stand (the ref table's displays stand absent — the
 *  boolean's labels come from the catalog). */
const NO_DISPLAYS: Record<string, string> = {};

interface FilterValuePickerProps {
  kind: "boolean" | "enum" | "row-link" | "user";
  /** The current value (the wire's boolean / the ref's id / the empty stand). */
  value: unknown;
  onChange: (value: unknown) => void;
  /** The ref table's data (the enum's options, the row-link's rows). */
  refTable?: RefTableData;
}

function FilterValuePicker({ kind, value, onChange, refTable }: FilterValuePickerProps) {
  const { t } = useTranslation("database");
  const [open, setOpen] = useState(false);
  const current = value === undefined || value === null || value === "" ? null : String(value);
  const rowIds = kind === "boolean" ? [] : (refTable?.rowIds ?? []);
  const displays = refTable?.displays ?? NO_DISPLAYS;
  const options: RefOption[] = rowIds.map((rowId) => {
    const color = refTable?.colors[rowId];
    return { value: rowId, label: displays[rowId] ?? rowId, ...(color === undefined ? {} : { color }) };
  });
  const provider = useContext(GridMentionContext);
  function displayLabel(id: string) {
    if (kind === "user") return `@${provider?.resolveLabel?.("user", id) || id}`;
    if (kind === "boolean") return t(`filter.boolean.${id}`);
    return displays[id] ?? id;
  }
  const label = current === null ? null : displayLabel(current);
  // The ref table's first load: the trigger stands a skeleton instead of
  // the raw row id, and the lists stand the skeleton rows.
  const loading = kind !== "boolean" && refTable?.loading === true;
  const close = () => setOpen(false);
  const pickUser = (id: string | null) => {
    close();
    onChange(id ?? undefined);
  };
  const noToggle = () => undefined;
  const pickRef = (rowId: string) => onChange(rowId);
  const clearRef = () => onChange(undefined);
  const pickBoolean = (option: string) => () => {
    setOpen(false);
    onChange(option === "true");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterTrigger
          data-slot="docblocks/filter-value"
          data-value-kind={kind}
          data-value={loading ? undefined : (current ?? undefined)}
          data-empty={current === null ? true : undefined}
          className="min-w-0 flex-1 justify-start data-[empty=true]:text-muted-foreground"
        >
          {loading ? <Skeleton data-slot="docblocks/filter-value-loading" className="h-4 w-20" /> : (label ?? "—")}
        </FilterTrigger>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-2">
        {kind === "user" && <UserPicker value={current} onChange={pickUser} onCancel={close} />}
        {kind === "boolean" && (
          <div className="flex flex-col gap-0.5">
            {BOOLEAN_OPTION_VALUES.map((option) => (
              <Button
                key={option}
                type="button"
                variant="ghost"
                size="sm"
                data-slot="docblocks/filter-value-option"
                data-value={option}
                data-active={option === current ? "true" : undefined}
                className={cn(
                  "w-full cursor-pointer justify-start rounded-md px-2 py-1.5 font-normal",
                  option === current && "bg-muted"
                )}
                onClick={pickBoolean(option)}
              >
                {t(`filter.boolean.${option}`)}
              </Button>
            ))}
          </div>
        )}
        {kind === "enum" && (
          <OptionPickerList
            options={options}
            multi={false}
            values={current === null ? [] : [current]}
            currentEmpty={current === null}
            loading={loading}
            onPick={pickRef}
            onToggle={noToggle}
            onClear={clearRef}
            onEditEnd={close}
          />
        )}
        {kind === "row-link" && (
          <RowLinkPickerList
            rowIds={rowIds}
            displays={displays}
            loading={loading}
            onPick={pickRef}
            onClear={clearRef}
            onEditEnd={close}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export { FilterValuePicker };
