/**
 * The cell's per-type's editors (the number's edit stand, the date /
 * datetime's pickers, the boolean's checkbox — the cell's content's stand
 * renders them over the value input's kind).
 */
import { useTranslation } from "react-i18next";

import { Calendar } from "../../../shared/ui/Calendar";
import { Checkbox } from "../../../shared/ui/Checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "../../../shared/ui/Popover";
import { Separator } from "../../../shared/ui/Separator";
import { TimeSegments } from "../../../shared/ui/TimeSegments";
import { cn } from "../../../shared/ui/cn";
import type { BridgeColumn } from "../../bridge";
import { formatExactNumberValue, formatNumberValue } from "../../number-format";
import { dateCellLabel, dateTimeCellLabel } from "../cell-datetime";
import { PICKER_SIDE_OFFSET_PX } from "../constants";
import { numberDisplayAttrs } from "../number-display";
import { columnDisplayName } from "../system-columns";
import { CellDisplay } from "./CellDisplay";
import { CellEditInput } from "./CellEditInput";
import { numberInputRulesOf } from "./number-input";

interface NumberCellProps {
  column: BridgeColumn;
  empty: boolean;
  editing: boolean;
  rawValue: string;
  textDraft: string | null;
  setTextDraft: (draft: string) => void;
  onEnd: () => void;
  onCancel: () => void;
}

function numberCellDisplay(column: BridgeColumn, raw: string): string {
  if (column.exactNumber !== undefined) return formatExactNumberValue(raw, column.exactNumber, column);
  const numeric = raw === "" ? null : Number(raw);
  return numeric !== null && Number.isFinite(numeric) ? formatNumberValue(numeric, numberDisplayAttrs(column)) : raw;
}

function NumberCell({ column, empty, editing, rawValue, textDraft, setTextDraft, onEnd, onCancel }: NumberCellProps) {
  if (!editing) {
    const display = empty ? "" : numberCellDisplay(column, rawValue);
    return <CellDisplay text={display} alignRight />;
  }
  return (
    <CellEditInput
      draft={textDraft ?? ""}
      rules={numberInputRulesOf(column)}
      onDraftChange={setTextDraft}
      onEnd={onEnd}
      onCancel={onCancel}
      alignRight
    />
  );
}

interface DateCellProps {
  dateValue: Date | null;
  editing: boolean;
  dateOnOpenChange: (open: boolean) => void;
  onDateSelect: (day: Date | undefined) => void;
}

function DateCell({ dateValue, editing, dateOnOpenChange, onDateSelect }: DateCellProps) {
  const { i18n } = useTranslation("database");
  return (
    <Popover open={editing} onOpenChange={dateOnOpenChange}>
      <PopoverTrigger asChild>
        <CellDisplay text={dateValue !== null ? dateCellLabel(dateValue, i18n.language) : ""} />
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={PICKER_SIDE_OFFSET_PX} className="w-auto p-0">
        <Calendar
          mode="single"
          selected={dateValue ?? undefined}
          {...(dateValue !== null ? { defaultMonth: dateValue } : {})}
          onSelect={onDateSelect}
        />
      </PopoverContent>
    </Popover>
  );
}

interface DateTimeCellProps {
  rowId: string;
  column: BridgeColumn;
  dateValue: Date | null;
  draftDate: Date | null;
  draftTime: string | null;
  editing: boolean;
  setDraftTime: (time: string | null) => void;
  onDateTimeDaySelect: (day: Date | undefined) => void;
  dateTimeOnOpenChange: (open: boolean) => void;
  onDateTimePopoverKeyDown: (event: React.KeyboardEvent) => void;
  cancelDateTimeDraft: () => void;
}

function DateTimeCell({
  rowId,
  column,
  dateValue,
  draftDate,
  draftTime,
  editing,
  setDraftTime,
  onDateTimeDaySelect,
  dateTimeOnOpenChange,
  onDateTimePopoverKeyDown,
  cancelDateTimeDraft,
}: DateTimeCellProps) {
  const { i18n } = useTranslation("database");
  return (
    <Popover open={editing} onOpenChange={dateTimeOnOpenChange}>
      <PopoverTrigger asChild>
        <CellDisplay text={dateValue !== null ? dateTimeCellLabel(dateValue, i18n.language) : ""} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={PICKER_SIDE_OFFSET_PX}
        className="w-auto p-0"
        onKeyDown={onDateTimePopoverKeyDown}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          cancelDateTimeDraft();
        }}
      >
        <Calendar
          mode="single"
          selected={draftDate ?? undefined}
          defaultMonth={dateValue ?? undefined}
          onSelect={onDateTimeDaySelect}
        />
        <Separator />
        <div className="p-2">
          <TimeSegments id={`db-cell-time-${rowId}-${column.id}`} value={draftTime} onChange={setDraftTime} clearable />
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface BooleanCellProps {
  column: BridgeColumn;
  value: unknown;
  editing: boolean;
  singleSelected: boolean;
  onCheckboxPress: (event: React.MouseEvent<HTMLSpanElement>) => void;
  noOp: () => void;
}

function BooleanCell({ column, value, editing, singleSelected, onCheckboxPress, noOp }: BooleanCellProps) {
  const { t } = useTranslation("database");
  const label = columnDisplayName(column, t);
  // The checkbox's interactive stand: over the sole selection the
  // press over the checkbox is the toggle (the pointer cursor);
  // otherwise it stands pointer-transparent (the single press is the
  // cell selection, the double press is the toggle over the wrapper).
  const checkboxInteractive = singleSelected && !editing;
  return (
    <span
      data-slot="docblocks/database-cell-checkbox-wrap"
      className={cn(
        "flex w-full items-center justify-center px-1",
        checkboxInteractive ? "cursor-pointer" : "pointer-events-none"
      )}
      onClick={onCheckboxPress}
    >
      <Checkbox
        data-slot="docblocks/database-cell-checkbox"
        aria-label={label}
        checked={value === true}
        onCheckedChange={noOp}
        className="pointer-events-none"
      />
    </span>
  );
}

export { BooleanCell, DateCell, DateTimeCell, NumberCell };
