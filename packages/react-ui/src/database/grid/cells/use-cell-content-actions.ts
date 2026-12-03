/** The cell content's actions (the date / the datetime / the boolean): the
 *  date pick's ISO commit, the datetime's deferred commit over the popover's
 *  close + the Escape's cancel, the Enter's commit stand, and the boolean's
 *  armed toggle. The cell content's renders take the returned handlers (the
 *  closures stay out of the render body). */
import { format } from "date-fns";

import { dateOnly } from "../cell-datetime";

interface CellContentActionsArgs {
  value: unknown;
  onChange: (value: unknown, expectedRevision?: string) => void;
  onEditEnd: () => void;
  setDraftDate: (date: Date | null) => void;
  commitDateTime: () => void;
  closeCommittedRef: { current: boolean };
  dateTimeCancelledRef: { current: boolean };
  booleanPress: { current: { armed: boolean; toggledTs: number } };
}

interface CellContentActions {
  noOp: () => undefined;
  clearValue: () => void;
  dateOnOpenChange: (open: boolean) => void;
  onDateSelect: (day: Date | undefined) => void;
  onDateTimeDaySelect: (day: Date | undefined) => void;
  dateTimeOnOpenChange: (open: boolean) => void;
  cancelDateTimeDraft: () => void;
  onDateTimePopoverKeyDown: (event: React.KeyboardEvent) => void;
  onCheckboxPress: (event: React.MouseEvent<HTMLSpanElement>) => void;
}

function useCellContentActions({
  value,
  onChange,
  onEditEnd,
  setDraftDate,
  commitDateTime,
  closeCommittedRef,
  dateTimeCancelledRef,
  booleanPress,
}: CellContentActionsArgs): CellContentActions {
  const noOp = () => undefined;
  const clearValue = () => onChange(null);
  const dateOnOpenChange = (open: boolean) => {
    if (!open) onEditEnd();
  };
  const onDateSelect = (day: Date | undefined) => {
    // The pick commits the ISO date (the same-day pick clears it — the
    // day-picker's toggle) + closes the popover.
    const next = day === undefined || day === null ? null : dateOnly(day);
    onChange(next === null ? null : format(next, "yyyy-MM-dd"));
    onEditEnd();
  };
  // The day-picker's same-day toggle (the undefined stand) resets no draft
  // date: the datetime's commit is deferred to the close, so the toggle
  // would clear the draft date and lose the typed time (the clear stand is
  // the date cell's immediate-commit contract only).
  const onDateTimeDaySelect = (day: Date | undefined) => {
    if (day === undefined || day === null) return;
    setDraftDate(dateOnly(day));
  };
  const dateTimeOnOpenChange = (open: boolean) => {
    if (!open) {
      closeCommittedRef.current = true;
      // The Escape's cancel stand: the flag keeps the commit out (the
      // onEscapeKeyDown's preventDefault stands the radix's own close
      // out — the guard stands the radix's close paths' parity).
      if (!dateTimeCancelledRef.current) commitDateTime();
      onEditEnd();
    }
  };
  // The Escape's cancel: the draft's drop (no write over the wire) — the
  // session's close stands over the grid's teardown stand (the flag's
  // guard above keeps the commit out).
  const cancelDateTimeDraft = () => {
    dateTimeCancelledRef.current = true;
    onEditEnd();
  };
  // The Enter's commit stand (the popover's keys): the commit + the close
  // stand the draft (the date + the time as set); the day's button keeps
  // the native's activation (the `data-day` hook's stand — the pick stands
  // the draft, the popover stands open over the time's input).
  const onDateTimePopoverKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter") return;
    if ((event.target as HTMLElement).closest("[data-day]") !== null) return;
    event.preventDefault();
    closeCommittedRef.current = true;
    commitDateTime();
    onEditEnd();
  };
  // The press stands the toggle only over the armed stand (the cell stood
  // the sole selection at the press — the selecting press stands no
  // toggle; the double press's second click is the detail guard). The
  // toggle's timestamp arms the wrapper's dblclick guard.
  const onCheckboxPress = (event: React.MouseEvent<HTMLSpanElement>) => {
    if (event.detail > 1) return;
    if (!booleanPress.current.armed) return;
    booleanPress.current.toggledTs = Date.now();
    onChange(value === true ? false : true);
  };
  return {
    noOp,
    clearValue,
    dateOnOpenChange,
    onDateSelect,
    onDateTimeDaySelect,
    dateTimeOnOpenChange,
    cancelDateTimeDraft,
    onDateTimePopoverKeyDown,
    onCheckboxPress,
  };
}

export { useCellContentActions };
