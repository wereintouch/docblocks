/**
 * The filter's value's input over the column's annotation (the `in` /
 * `not in`'s multi-value's comma list, the per-type's inputs — the number /
 * the text, the date / the datetime's pickers, the boolean / the enum / the
 * row-link's popover pickers).
 */
import { useTranslation } from "react-i18next";

import { useEffect, useRef, useState } from "react";

import { DatePicker, DateTimePicker, Input } from "../../shared/ui";
import { columnAnnotation } from "../bridge";
import type { BridgeColumn } from "../bridge";
import { formatCellDateTime, parseCellDateTime } from "../grid/cell-datetime";
import { allowsNumberCharAt, hasInsertableNumber, isNumberDraft, sanitizeNumberFragment } from "../grid/cells";
import type { NumberInputRules } from "../grid/cells";
import { refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { ExactNumberInput } from "./ExactNumberInput";
import { FilterRefMultiValue } from "./FilterRefMultiValue";
import { FilterValuePicker } from "./FilterValuePicker";
import { exactFilterValueKind } from "./utils";

/** The filter's number value's draft's rules (the query's stand — the
 * column's `decimals` cap does not gate the filter: a value more precise
 * than the column's display digits is a legitimate query; the minus is
 * always allowed — the condition is a read, not a write). */
const FILTER_NUMBER_RULES: NumberInputRules = { allowNegative: true, decimals: null };

/** The number's value input (the text field over the decimal's keypad —
 * the cell's number input's parity): the draft stands local (the partial
 * drafts' hold — the lone minus, the trailing dot over the propagated
 * value), the typed character's gate over the caret keeps the draft a
 * valid number (a mid-value minus never enters — the value and the caret
 * stand put), and the parsed value propagates over the change only when
 * it stands a finite number (a lone-minus draft stands no propagation —
 * the last propagated stand). An external value's change (the operator /
 * the column's flip, the Clear) re-seeds the draft; the input's own commit
 * stands the draft (the partial's precision over the propagated number).
 * A pasted fragment stands the cell's input's stand: a valid one takes the
 * browser's native insertion, a partially valid one splices its sanitized
 * stand over the selection (the position's stand), a fragment with no
 * digits stands no insertion. */
function NumberValueInput({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const draftOf = (incoming: unknown) => (incoming === undefined || incoming === null ? "" : String(incoming));
  const [draft, setDraft] = useState(() => draftOf(value));
  // The last propagated stand (the external re-seed's gate — the input's
  // own commit keeps the draft's precision over the propagated number).
  const committedRef = useRef(value);
  useEffect(() => {
    if (value === committedRef.current) return;
    committedRef.current = value;
    setDraft(draftOf(value));
  }, [value]);

  const propagate = (raw: string) => {
    const parsed = Number(raw);
    if (raw === "" || Number.isFinite(parsed)) {
      committedRef.current = raw === "" ? undefined : parsed;
      onChange(raw === "" ? undefined : parsed);
    }
  };

  const onNumberChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    // The non-typed input's paths (the autofill / the IME's commit): a raw
    // that does not fit the draft's shape stands no propagation (the draft
    // stands).
    if (!isNumberDraft(raw, FILTER_NUMBER_RULES)) return;
    setDraft(raw);
    propagate(raw);
  };

  const onNumberKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.ctrlKey || event.metaKey) return;
    if (event.key.length !== 1) return;
    const input = event.target as HTMLInputElement;
    // The caret's position's stand (the cell's input's parity): the
    // character stands only where the insertion keeps the draft a valid
    // number — a mid-value minus never enters.
    const start = input.selectionStart ?? 0;
    if (!allowsNumberCharAt(input.value, start, input.selectionEnd ?? start, event.key, FILTER_NUMBER_RULES)) {
      event.preventDefault();
    }
  };

  const onNumberPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    const fragment = sanitizeNumberFragment(text, FILTER_NUMBER_RULES);
    if (fragment === text) return; // the valid stand — the browser's own insertion
    event.preventDefault();
    if (!hasInsertableNumber(fragment)) return;
    const input = event.target as HTMLInputElement;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? start;
    const next = `${draft.slice(0, start)}${fragment}${draft.slice(end)}`;
    // The position's stand (the fragment's minus over the value's middle
    // stands no splice).
    if (!isNumberDraft(next, FILTER_NUMBER_RULES)) return;
    setDraft(next);
    propagate(next);
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      size="sm"
      data-slot="docblocks/filter-value"
      className="min-w-0 flex-1 border-input"
      value={draft}
      onChange={onNumberChange}
      onKeyDown={onNumberKeyDown}
      onPaste={onNumberPaste}
    />
  );
}

interface ValueInputProps {
  column: BridgeColumn;
  operator: string;
  value: unknown;
  onChange: (value: unknown) => void;
  refTableData?: RefTableDataMap;
}

/** The value input per the annotation (the `in` / `not in` multi-value: the
 *  ref columns' option-list picker, the plain types' comma list). The
 *  input stands the row's leftover (the field / the operator take their
 *  content width, the value fills the rest — the single line's stand). */
function ValueInput({ column, operator, value, onChange, refTableData }: ValueInputProps) {
  const { t } = useTranslation("database");
  if (column.exactNumber !== undefined) {
    const valueKind = exactFilterValueKind(column, operator);
    if (valueKind === "none") return null;
    const inputKey = JSON.stringify([column.id, column.exactNumber, operator, valueKind]);
    return (
      <ExactNumberInput
        key={inputKey}
        kind={column.exactNumber}
        label={column.name}
        operator={operator}
        valueKind={valueKind}
        value={value}
        onChange={onChange}
      />
    );
  }
  const multiValue = operator === "in" || operator === "not in";
  const annotation = columnAnnotation(column);
  const onMultiChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const parts = event.target.value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    onChange(parts.length > 0 ? parts : undefined);
  };
  const onScalarChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    onChange(event.target.value === "" ? undefined : event.target.value);
  // The column's ref entry's data (the enum's options / the row-link's
  // rows) — the absent entry stands no reference.
  const refTableOf = () => {
    const refEntry = refEntryOf(column);
    return refEntry === undefined ? undefined : refTableData?.[refEntryKey(refEntry)];
  };

  if (multiValue) {
    // The ref columns' multi-value stands the option list's checkboxes
    // (the labels over the wire's id array); the plain types keep the
    // comma list.
    if (annotation.valueInput === "enum" || annotation.valueInput === "row-link") {
      const values = Array.isArray(value)
        ? value.map(String)
        : value === undefined || value === null || value === ""
          ? []
          : [String(value)];
      return (
        <FilterRefMultiValue kind={annotation.valueInput} values={values} refTable={refTableOf()} onChange={onChange} />
      );
    }
    const text = Array.isArray(value) ? value.join(", ") : value === undefined || value === null ? "" : String(value);
    return (
      <Input
        type="text"
        size="sm"
        data-slot="docblocks/filter-value"
        className="min-w-0 flex-1 border-input"
        placeholder={t("filter.valuePlaceholder")}
        value={text}
        onChange={onMultiChange}
      />
    );
  }
  if (column.type === "user" && !column.refKind)
    return <FilterValuePicker kind="user" value={value} onChange={onChange} />;
  switch (annotation.valueInput) {
    case "number":
      return <NumberValueInput value={value} onChange={onChange} />;
    case "boolean":
      // A boolean cell is never null: the picker stands the two options and
      // no empty's entry.
      return <FilterValuePicker kind="boolean" value={value} onChange={onChange} />;
    case "date":
      // The shared single-date picker over the wire's "YYYY-MM-DD" (the
      // re-pick's toggle commits the clear — the raw input's empty-stand
      // contract).
      return (
        <DatePicker
          data-slot="docblocks/filter-value"
          className="h-8 min-w-0 flex-1 px-2 py-0.5"
          value={parseCellDateTime(value)}
          onSelect={(date) => onChange(formatCellDateTime(date) ?? undefined)}
        />
      );
    case "datetime":
      // The shared date-and-time picker over the wire's
      // "YYYY-MM-DD[THH:MM[:SS]]" (the commit stands on the Enter + the
      // popover's close, the Escape cancels the draft — the cell's
      // datetime's contract; the midnight zero stands the date only).
      return (
        <DateTimePicker
          data-slot="docblocks/filter-value"
          className="h-8 min-w-0 flex-1 px-2 py-0.5"
          value={parseCellDateTime(value)}
          onSelect={(date) => onChange(formatCellDateTime(date) ?? undefined)}
        />
      );
    case "enum":
    case "row-link": {
      // The ref value stand (the cell editor's pickers over the ref table's
      // options / rows — the many cardinality's `is` / `is not` take the
      // SINGLE value: the match stands over the containment in the cell's
      // array). The display stands the ref table's label, the wire the id.
      return (
        <FilterValuePicker kind={annotation.valueInput} value={value} onChange={onChange} refTable={refTableOf()} />
      );
    }
    default:
      return (
        <Input
          type="text"
          size="sm"
          data-slot="docblocks/filter-value"
          className="min-w-0 flex-1 border-input"
          value={value === undefined || value === null ? "" : String(value)}
          onChange={onScalarChange}
        />
      );
  }
}

export { ValueInput };
