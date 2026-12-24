/** The shared option picker's list (the single's / the multi's): the
 *  search's row, the empty's option, and the options over the configured's
 *  order. */
import { useTranslation } from "react-i18next";

import { useState } from "react";

import { Button } from "../../../shared/ui/Button";
import { Checkbox } from "../../../shared/ui/Checkbox";
import { Input } from "../../../shared/ui/Input";
import { cn } from "../../../shared/ui/cn";
import { PickerSkeleton } from "./PickerSkeleton";
import { OPTION_CHIP_INK } from "./constants";
import type { RefOption } from "./models";

function OptionPickerList({
  options,
  multi,
  values,
  currentEmpty,
  tall,
  onPick,
  onToggle,
  onClear,
  onEditEnd,
  loading = false,
}: {
  options: RefOption[];
  multi: boolean;
  /** The selected's values (the single's stand: the current's value over
   *  the array; the multi's stand: the committed's array). */
  values: string[];
  /** The single's empty's stand (the cell stands no value): the clear's
   *  row stands the selected's background (the current's state's stand). */
  currentEmpty?: boolean;
  /** The overflow's popover's stand (the list's height's stretch — the
   *  values' full's stand over the scroll's inner stand). */
  tall?: boolean;
  onPick: (value: string) => void;
  onToggle: (value: string) => void;
  onClear?: () => void;
  onEditEnd: () => void;
  /** The ref table's first load: the skeleton rows stand the list (never
   *  the raw row ids). */
  loading?: boolean;
}) {
  const { t } = useTranslation("database");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const filtered = needle === "" ? options : options.filter((option) => option.label.toLowerCase().includes(needle));
  const noOp = () => undefined;
  const onQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value);
  const onClearOption = () => {
    onClear?.();
    onEditEnd();
  };
  const pickOption = (option: RefOption) => () => {
    if (multi) onToggle(option.value);
    else {
      onPick(option.value);
      onEditEnd();
    }
  };

  const activate = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.currentTarget.click();
  };

  // The first load stands the skeleton list (no search over the empty data,
  // no option rows — the raw row ids never render).
  if (loading) return <PickerSkeleton />;

  return (
    <div className="flex flex-col gap-2">
      <Input
        size="sm"
        type="search"
        data-slot="docblocks/database-enum-picker-search"
        autoFocus
        placeholder={t("picker.searchOptions")}
        className="h-7 cursor-text text-xs focus:bg-muted/40"
        value={query}
        onChange={onQueryChange}
      />
      <div
        data-slot="docblocks/database-enum-picker-list"
        className={cn("overflow-y-auto", tall ? "max-h-80" : "max-h-48")}
      >
        <div className="flex flex-col gap-1">
          {onClear !== undefined && (
            <Button
              data-slot="docblocks/database-enum-picker-clear"
              variant="ghost"
              size="sm"
              className={cn(
                "w-full cursor-pointer justify-start rounded-lg px-2 py-1.5 text-sm font-normal",
                "text-muted-foreground",
                currentEmpty && "bg-muted text-foreground"
              )}
              onClick={onClearOption}
            >
              —
            </Button>
          )}
          {filtered.map((option) => (
            <div
              key={option.value}
              data-slot={multi ? "docblocks/database-ref-multi-option" : "docblocks/database-enum-picker-row"}
              data-option-value={option.value}
              data-state={multi ? (values.includes(option.value) ? "checked" : "unchecked") : undefined}
              role={multi ? undefined : "button"}
              tabIndex={multi ? undefined : 0}
              onKeyDown={multi ? undefined : activate}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm",
                "text-foreground hover:bg-accent",
                values.includes(option.value) && "bg-muted"
              )}
              onClick={pickOption(option)}
            >
              {multi && (
                <Checkbox
                  aria-label={option.label}
                  checked={values.includes(option.value)}
                  onCheckedChange={noOp}
                  className="pointer-events-none"
                />
              )}
              <span
                style={
                  option.color !== undefined ? { backgroundColor: option.color, color: OPTION_CHIP_INK } : undefined
                }
                className={cn(
                  "max-w-full shrink truncate rounded-lg px-2 leading-5",
                  option.color === undefined && "bg-muted"
                )}
              >
                {option.label}
              </span>
            </div>
          ))}
          {filtered.length === 0 && (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">{t("common:noOptions")}</div>
          )}
        </div>
      </div>
    </div>
  );
}

export { OptionPickerList };
