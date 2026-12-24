/**
 * The number cell's edit input's rules: the accepted characters, the
 * fraction's digit cap, and the draft's shape's gate. The input stands a
 * plain text field (`inputmode="decimal"`), so the caret is observable —
 * for classic numbers, a character is accepted only where replacing the
 * selection at the caret keeps the draft a valid number:
 * the minus at the head only (a mid-value minus never enters — the value
 * and the caret stand put), the dot once, a digit anywhere. A digit past
 * the cap cuts the fraction's tail on the change; a non-typed value that
 * does not fit the shape (the autofill / the IME's paths) restores the
 * draft over the same change's stand; the commit's parse is the final
 * gate. Exact-number drafts bypass the classic input restrictions.
 */
import type { BridgeColumn } from "../../bridge";
import { INTEGER_NUMBER_TYPES } from "../number-display";

/** The number column's edit-input rules. */
interface NumberInputRules {
  /** Whether a leading minus is accepted (the column's `allowNegative`). */
  allowNegative: boolean;
  /** The fraction's digit cap; 0 = an integer column (no dot), null = the
   *  cap stands unknown (a float column without the explicit digits). */
  decimals: number | null;
  exactNumber?: BridgeColumn["exactNumber"];
}

const MAX_DECIMALS = 10;
const DIGIT = /^\d$/;
// A partial draft stands (an empty value, a lone minus, a trailing dot):
// the commit's parse is the final gate.
const NUMBER_DRAFT = /^-?\d*(?:\.\d*)?$/;
const HAS_DIGIT = /\d/;

/** The column's input rules: the explicit `decimals` stands the cap (0 =
 *  the integer), the integer types stand 0 without it, and the other types
 *  stand the unknown cap (the step's own stand — the fractional digits
 *  must stay typeable). */
function numberInputRulesOf(column: BridgeColumn): NumberInputRules {
  const allowNegative = column.allowNegative !== false;
  const exactNumber = column.exactNumber;
  // Display precision does not cap exact numeric drafts.
  if (exactNumber !== undefined) {
    return { allowNegative, decimals: exactNumber === "integer" ? 0 : null, exactNumber };
  }
  if (column.decimals !== undefined) {
    const decimals = Math.max(0, Math.min(MAX_DECIMALS, Math.trunc(Number(column.decimals)) || 0));
    return { allowNegative, decimals };
  }
  const base = column.type.replace(/\[\]$/, "").trim();
  return { allowNegative, decimals: INTEGER_NUMBER_TYPES.includes(base) ? 0 : null };
}

/** The draft's shape (the allowNegative's gate over the minus). */
function isNumberDraft(raw: string, rules: NumberInputRules): boolean {
  if (!NUMBER_DRAFT.test(raw)) return false;
  return rules.allowNegative || !raw.startsWith("-");
}

/** The fraction's digit count (0 without a dot). */
function fractionLength(raw: string): number {
  const dot = raw.indexOf(".");
  return dot === -1 ? 0 : raw.length - dot - 1;
}

/** The fractional tail's cut over the cap (the dot drops with a 0 cap). */
function truncateFraction(raw: string, cap: number): string {
  const dot = raw.indexOf(".");
  if (dot === -1) return raw;
  return raw.slice(0, cap === 0 ? dot : dot + cap + 1);
}

/** The typed character's stand over the caret (the keydown's filter): a
 *  digit stands anywhere; the dot and the minus stand only where the
 *  browser's insertion keeps the draft a valid number — the minus at the
 *  head only (over the `allowNegative`'s gate), the dot once (and never in
 *  an integer column). */
function allowsNumberCharAt(draft: string, start: number, end: number, char: string, rules: NumberInputRules): boolean {
  if (DIGIT.test(char)) return true;
  const standsAfterInsert = (fragment: string) =>
    isNumberDraft(`${draft.slice(0, start)}${fragment}${draft.slice(end)}`, rules);
  if (char === ".") return rules.decimals !== 0 && standsAfterInsert(".");
  return char === "-" && standsAfterInsert("-");
}

/** The change's stand: null = the raw value does not fit the column's
 *  draft (the input's change restores the draft), otherwise the value to
 *  stand — the over-cap fraction's tail cuts, unless the draft already
 *  carried more digits than the cap (a stored value's own precision never
 *  loses the typed stand). */
function normalizeNumberDraft(raw: string, draft: string, rules: NumberInputRules): string | null {
  if (rules.exactNumber !== undefined) return raw;
  if (!isNumberDraft(raw, rules)) return null;
  const cap = rules.decimals;
  if (cap === null) return raw;
  if (fractionLength(raw) <= cap) return raw;
  if (fractionLength(draft) > cap) return raw;
  return truncateFraction(raw, cap);
}

/** The pasted fragment's sanitized stand: the minus keeps the head only,
 *  the non-numeric characters drop, the first dot only stands, and the
 *  fraction's cap cuts the tail. */
function sanitizeNumberFragment(raw: string, rules: NumberInputRules): string {
  const negative = rules.allowNegative && raw.trimStart().startsWith("-");
  const cleaned = raw.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  const whole = dot === -1 ? cleaned : cleaned.slice(0, dot);
  const fraction = dot === -1 ? "" : cleaned.slice(dot + 1).replace(/\./g, "");
  const cap = rules.decimals;
  const kept = cap === null ? fraction : fraction.slice(0, cap);
  const dotStands = dot !== -1 && cap !== 0;
  return `${negative ? "-" : ""}${whole}${dotStands ? `.${kept}` : ""}`;
}

/** Whether the fragment carries a number at all (a fragment of separators
 *  only stands no insertion). */
function hasInsertableNumber(fragment: string): boolean {
  return HAS_DIGIT.test(fragment);
}

export {
  allowsNumberCharAt,
  hasInsertableNumber,
  isNumberDraft,
  normalizeNumberDraft,
  numberInputRulesOf,
  sanitizeNumberFragment,
};
export type { NumberInputRules };
