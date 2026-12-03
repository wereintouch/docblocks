/** The cell's text / number edit input (the dumb controlled draft stand). */
import { Input } from "../../../shared/ui/Input";
import { cn } from "../../../shared/ui/cn";
import { CELL_INPUT } from "../constants";
import type { NumberInputRules } from "./number-input";
import { allowsNumberChar, hasInsertableNumber, normalizeNumberDraft, sanitizeNumberFragment } from "./number-input";

/** The cell's edit input (the text / the number): the dumb controlled
 * stand — the draft stands in the cell (the grid's session teardown — the
 * outside press, the other cell's press — drops the session before the
 * DOM's blur stands, so the commit must not depend on the blur: the cell
 * commits the draft on the teardown, like the datetime's close commit).
 * The Enter stands the blur (the commit path); the Escape cancels the
 * draft without a write.
 *
 * The number input filters at the input itself: a character the column
 * rejects never enters (the caret and the value stay), so the browser's
 * `badInput` state — a rejected typed character blanks the input's value
 * while its text stays on screen, and the commit would then null the cell
 * — never arises from typing. A residual `badInput` (a drop, an autofill)
 * restores the draft. A pasted fragment stands the same filter: a valid
 * one takes the browser's native insertion, a partially valid one inserts
 * its sanitized stand (the number input exposes no caret, so the sanitized
 * paste replaces the draft), and a fragment with no digits stands no
 * insertion. */
interface CellEditInputProps {
  draft: string;
  kind: "text" | "number";
  /** The number column's rules (the text kind stands none). */
  rules?: NumberInputRules;
  /** The number input's minimum (the non-negative column stands 0). */
  min?: number;
  /** The number input's step stand (the column's decimals). */
  step?: string;
  /** The number column's right align (the type's contract — the value and
   * the input's text stand the right edge). */
  alignRight?: boolean;
  onDraftChange: (draft: string) => void;
  /** The blur / the Enter — the session's end (the cell commits the draft). */
  onEnd: () => void;
  /** The Escape — the draft's cancel (the session closes, no write). */
  onCancel: () => void;
}
function CellEditInput({
  draft,
  kind,
  rules,
  min,
  step,
  alignRight,
  onDraftChange,
  onEnd,
  onCancel,
}: CellEditInputProps) {
  const numberRules = kind === "number" ? rules : undefined;

  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (numberRules === undefined) {
      onDraftChange(event.target.value);
      return;
    }
    const input = event.target;
    // The residual badInput state: the input's value is blank while the
    // user's text stands on screen — the draft's stand restores the field.
    if (input.validity.badInput) {
      input.value = draft;
      return;
    }
    const next = normalizeNumberDraft(input.value, draft, numberRules);
    if (next === null) {
      input.value = draft;
      return;
    }
    if (next !== input.value) input.value = next;
    onDraftChange(next);
  };

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
    if (event.key === "Escape") onCancel();
    if (numberRules === undefined) return;
    // The shortcuts (Ctrl/Meta + a letter) stay the browser's; an AltGr
    // letter is a character and stands the filter.
    if ((event.ctrlKey || event.metaKey) && !event.altKey) return;
    if (event.key.length !== 1) return;
    if (!allowsNumberChar(draft, event.key, numberRules)) event.preventDefault();
  };

  const onInputPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    if (numberRules === undefined) return;
    const text = event.clipboardData.getData("text");
    const fragment = sanitizeNumberFragment(text, numberRules);
    if (fragment === text) return;
    event.preventDefault();
    if (!hasInsertableNumber(fragment)) return;
    onDraftChange(fragment);
  };

  return (
    <Input
      size="sm"
      type={kind === "number" ? "number" : "text"}
      data-slot="docblocks/database-cell-input"
      autoFocus
      min={min}
      step={step}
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
