/** The number cell's edit input (the dumb controlled draft stand). The
 * text input over `inputmode="decimal"` (the caret's observability — the
 * `type="number"`'s caret is not exposed, so a rejected mid-value minus
 * would blank the field and re-seat the caret over the restore). The
 * draft stands in the cell (the grid's session teardown — the outside
 * press, the other cell's press — drops the session before the DOM's blur
 * stands, so the commit must not depend on the blur: the cell commits the
 * draft on the teardown, like the datetime's close commit). The Enter
 * stands the blur (the commit path); the Escape cancels the draft without
 * a write.
 *
 * For classic number columns, the keydown filter reads the caret and
 * keeps rejected characters out. A mid-value minus is not inserted (the
 * value and the caret stand put) — the commit never sees a rejected
 * insert. A residual non-typed value (a drop, an autofill) restores the
 * draft over the change's stand. A pasted fragment stands the same
 * filter: a valid one takes the browser's native insertion, a partially
 * valid one inserts its sanitized stand (the fragment's replacement — the
 * position is not re-seated), and a fragment with no digits stands no
 * insertion. Exact-number drafts retain typed characters so a malformed
 * draft cannot become a valid value by dropping characters. Exact paste
 * accepts only an insertion that leaves a canonical value. */
import { Input } from "../../../shared/ui/Input";
import { cn } from "../../../shared/ui/cn";
import { parseExactNumberValue } from "../../number-format";
import { CELL_INPUT } from "../constants";
import type { NumberInputRules } from "./number-input";
import { allowsNumberCharAt, hasInsertableNumber, normalizeNumberDraft, sanitizeNumberFragment } from "./number-input";

interface CellEditInputProps {
  label?: string;
  draft: string;
  /** The number column's rules (the minus / the dot / the fraction's cap). */
  rules: NumberInputRules;
  /** The number column's right align (the type's contract — the value and
   * the input's text stand the right edge). */
  alignRight?: boolean;
  onDraftChange: (draft: string) => void;
  /** The blur / the Enter — the session's end (the cell commits the draft). */
  onEnd: () => void;
  /** The Escape — the draft's cancel (the session closes, no write). */
  onCancel?: () => void;
}
function CellEditInput({ label, draft, rules, alignRight, onDraftChange, onEnd, onCancel }: CellEditInputProps) {
  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    // For classic drafts, non-typed changes that do not fit restore the field.
    const next = normalizeNumberDraft(input.value, draft, rules);
    if (next === null) {
      input.value = draft;
      return;
    }
    if (next !== input.value) input.value = next;
    onDraftChange(next);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
    if (event.key === "Escape") onCancel?.();
    if (rules.exactNumber !== undefined) return;
    // The shortcuts (Ctrl/Meta + a letter) stay the browser's; an AltGr
    // letter is a character and stands the filter.
    if ((event.ctrlKey || event.metaKey) && !event.altKey) return;
    if (event.key.length !== 1) return;
    const input = event.target as HTMLInputElement;
    // The caret's position's stand: the character stands only where the
    // browser's insertion keeps the draft a valid number — a mid-value
    // minus never enters (the value and the caret stand put).
    const start = input.selectionStart ?? 0;
    if (!allowsNumberCharAt(input.value, start, input.selectionEnd ?? start, event.key, rules)) {
      event.preventDefault();
    }
  };

  const onInputPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (rules.exactNumber !== undefined) {
      const input = event.currentTarget;
      const start = input.selectionStart ?? 0;
      const end = input.selectionEnd ?? start;
      const next = input.value.slice(0, start) + text + input.value.slice(end);
      if (text === "" || !parseExactNumberValue(next, rules.exactNumber, rules.allowNegative).ok)
        event.preventDefault();
      return;
    }
    const fragment = sanitizeNumberFragment(text, rules);
    if (fragment === text) return;
    event.preventDefault();
    if (!hasInsertableNumber(fragment)) return;
    onDraftChange(fragment);
  };

  return (
    <Input
      size="sm"
      type="text"
      aria-label={label}
      inputMode="decimal"
      autoFocus
      data-slot="docblocks/database-cell-input"
      className={cn(CELL_INPUT, alignRight && "text-right")}
      value={draft}
      onChange={onInputChange}
      onBlur={onEnd}
      onKeyDown={onInputKeyDown}
      onPaste={onInputPaste}
    />
  );
}

export { CellEditInput };
