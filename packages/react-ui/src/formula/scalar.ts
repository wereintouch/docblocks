/**
 * Exact decimal arithmetic over the exact-v1 scalar domain. The integer's
 * domain is the signed BIGINT; the numeric's is at most 1,000 total digits
 * (the zero in `0.x` counts) and at most 128 after the point. Canonical
 * ASCII base-10: the integer's part is `-?(0|[1-9][0-9]*)`, the numeric's
 * optional fraction ends in a nonzero digit; `-0`, a plus, whitespace, an
 * exponent, leading zeros and a JSON number are malformed.
 */
import type { FormulaScalarType } from "../database/bridge/extensions/formulas";

/** The signed 64-bit's bounds (the `integer`'s domain). */
const INTEGER_MIN = BigInt("-9223372036854775808");
const INTEGER_MAX = BigInt("9223372036854775807");

/** The numeric's digit budgets (the exact-v1's domain). */
const NUMERIC_MAX_DIGITS = 1_000;
const NUMERIC_MAX_SCALE = 128;

/** The division's fixed fractional places (half away from zero). */
const DIVISION_SCALE = 18;

/** The round's scale bounds (inclusive). */
const ROUND_SCALE_MIN = -1_000;
const ROUND_SCALE_MAX = 128;

const INTEGER_GRAMMAR = /^(0|-?[1-9][0-9]*)$/;
const NUMERIC_GRAMMAR = /^(?!-0$)-?(0|[1-9][0-9]*)(\.[0-9]*[1-9])?$/;

/** An exact decimal: value = unscaled * 10^-scale (scale >= 0, no trailing
 * fractional zeros). */
interface Decimal {
  unscaled: bigint;
  scale: number;
}

/** A domain check's outcome: the canonical string or the overflow stand. */
type ScalarOutcome<T> = { ok: true; value: T } | { ok: false; overflow: true };

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

/** Strips the trailing fractional zeros (0's scale stands 0). */
function normalize(value: Decimal): Decimal {
  let { unscaled, scale } = value;
  while (scale > 0 && unscaled % 10n === 0n) {
    unscaled /= 10n;
    scale -= 1;
  }
  return { unscaled, scale };
}

/** The canonical decimal string (the sole zero is `"0"`, never `-0`). */
function toCanonical(value: Decimal): string {
  const { unscaled, scale } = value;
  if (unscaled === 0n) return "0";
  const sign = unscaled < 0n ? "-" : "";
  const whole = abs(unscaled) / pow10(scale);
  const fraction = scale === 0 ? "" : `.${(abs(unscaled) % pow10(scale)).toString().padStart(scale, "0")}`;
  return sign + whole.toString() + fraction;
}

/** Parses a canonical numeric string (the grammar is the caller's stand;
 * a non-matching input returns undefined). */
function parseDecimal(value: string): Decimal | undefined {
  if (!NUMERIC_GRAMMAR.test(value)) return undefined;
  const negative = value.startsWith("-");
  const [integerPart = "", fractionPart = ""] = (negative ? value.slice(1) : value).split(".");
  const unscaled = (negative ? "-" : "") + integerPart + fractionPart;
  return { unscaled: BigInt(unscaled), scale: fractionPart.length };
}

/** A canonical integer string's check: the grammar + the BIGINT's bounds. */
function isCanonicalInteger(value: string): boolean {
  if (typeof value !== "string" || value.length > 20 || !INTEGER_GRAMMAR.test(value)) return false;
  const magnitude = BigInt(value);
  return magnitude >= INTEGER_MIN && magnitude <= INTEGER_MAX;
}

/** A canonical numeric string's check: the grammar + the digit budgets. */
function isCanonicalNumeric(value: string): boolean {
  if (typeof value !== "string" || !NUMERIC_GRAMMAR.test(value)) return false;
  const body = value.startsWith("-") ? value.slice(1) : value;
  const [integerPart = "", fractionPart = ""] = body.split(".");
  const digits = integerPart.length + fractionPart.length;
  return digits <= NUMERIC_MAX_DIGITS && fractionPart.length <= NUMERIC_MAX_SCALE;
}

/** A scalar literal's domain check (the malformed's stand is
 * `invalid_scalar`, the out-of-domain's magnitude / scale the
 * `numeric_overflow` stand). */
type LiteralCheck = "ok" | "invalid_scalar" | "numeric_overflow";

function checkIntegerLiteral(value: string): LiteralCheck {
  if (!INTEGER_GRAMMAR.test(value)) return "invalid_scalar";
  const magnitude = BigInt(value);
  return magnitude < INTEGER_MIN || magnitude > INTEGER_MAX ? "numeric_overflow" : "ok";
}

function checkNumericLiteral(value: string): LiteralCheck {
  if (!NUMERIC_GRAMMAR.test(value)) return "invalid_scalar";
  const body = value.startsWith("-") ? value.slice(1) : value;
  const [integerPart = "", fractionPart = ""] = body.split(".");
  if (integerPart.length + fractionPart.length > NUMERIC_MAX_DIGITS || fractionPart.length > NUMERIC_MAX_SCALE) {
    return "numeric_overflow";
  }
  return "ok";
}

/** The kind's scalar-domain check (integer / numeric). */
function isCanonicalScalar(kind: FormulaScalarType, value: string): boolean {
  return kind === "integer" ? isCanonicalInteger(value) : isCanonicalNumeric(value);
}

/** The domain check over a normalized decimal (the numeric's digit budgets). */
function inNumericDomain(value: Decimal): boolean {
  if (value.scale > NUMERIC_MAX_SCALE) return false;
  if (value.unscaled === 0n) return true;
  const wholeDigits = (abs(value.unscaled) / pow10(value.scale)).toString().length;
  return wholeDigits + value.scale <= NUMERIC_MAX_DIGITS;
}

function align(a: Decimal, b: Decimal): [Decimal, Decimal] {
  if (a.scale === b.scale) return [a, b];
  if (a.scale > b.scale) {
    return [a, { unscaled: b.unscaled * pow10(a.scale - b.scale), scale: a.scale }];
  }
  return [{ unscaled: a.unscaled * pow10(b.scale - a.scale), scale: b.scale }, b];
}

/** Rounds |value| / divisor (divisor > 0n) half away from zero, signed. */
function roundHalfAway(value: bigint, divisor: bigint): bigint {
  const sign = value < 0n ? -1n : 1n;
  const quotient = abs(value) / divisor;
  const rest = abs(value) % divisor;
  return sign * (rest * 2n >= divisor ? quotient + 1n : quotient);
}

/** The exact integer's add/sub/mul with the overflow's stand (no wrapping,
 * no widening, no abort). */
function integerArithmetic(kind: "add" | "sub" | "mul", a: bigint, b: bigint): ScalarOutcome<string> {
  const magnitude = kind === "add" ? a + b : kind === "sub" ? a - b : a * b;
  if (magnitude < INTEGER_MIN || magnitude > INTEGER_MAX) return { ok: false, overflow: true };
  return { ok: true, value: magnitude.toString() };
}

/** The exact decimal's add/sub/mul (the result's domain is checked). */
function decimalArithmetic(kind: "add" | "sub" | "mul", a: Decimal, b: Decimal): ScalarOutcome<string> {
  const [alignedA, alignedB] = align(a, b);
  const unscaled =
    kind === "add"
      ? alignedA.unscaled + alignedB.unscaled
      : kind === "sub"
        ? alignedA.unscaled - alignedB.unscaled
        : alignedA.unscaled * alignedB.unscaled;
  const scale = kind === "mul" ? alignedA.scale + alignedB.scale : alignedA.scale;
  const result = normalize({ unscaled, scale });
  return inNumericDomain(result) ? { ok: true, value: toCanonical(result) } : { ok: false, overflow: true };
}

/** The exact division to 18 fractional places (half away from zero). The
 * denominator's zero is the caller's `division_by_zero`, never here. */
function decimalDivision(numerator: Decimal, denominator: Decimal): ScalarOutcome<string> {
  const numeratorScaled = numerator.unscaled * pow10(denominator.scale);
  const denominatorScaled = abs(denominator.unscaled) * pow10(numerator.scale);
  const quotient = roundHalfAway(numeratorScaled * pow10(DIVISION_SCALE), denominatorScaled);
  const negative = numerator.unscaled < 0n !== denominator.unscaled < 0n;
  const result = normalize({ unscaled: negative ? -abs(quotient) : quotient, scale: DIVISION_SCALE });
  return inNumericDomain(result) ? { ok: true, value: toCanonical(result) } : { ok: false, overflow: true };
}

/** The exact round to the given scale (the scale is within the bounds). */
function decimalRound(value: Decimal, scale: number): ScalarOutcome<string> {
  if (scale >= 0) {
    const delta = value.scale - scale;
    const rounded = delta >= 0 ? roundHalfAway(value.unscaled, pow10(delta)) : value.unscaled * pow10(-delta);
    const result = normalize({ unscaled: rounded, scale });
    return inNumericDomain(result) ? { ok: true, value: toCanonical(result) } : { ok: false, overflow: true };
  }
  const step = -scale;
  const rounded = roundHalfAway(value.unscaled, pow10(value.scale + step));
  const result = normalize({ unscaled: rounded * pow10(step), scale: 0 });
  return inNumericDomain(result) ? { ok: true, value: toCanonical(result) } : { ok: false, overflow: true };
}

/** The round's scale bounds check (a valid BIGINT scale outside → the
 * `round_scale_out_of_range`, not an invalid AST and not an overflow). */
function isRoundScaleInBounds(scale: string): boolean {
  if (!INTEGER_GRAMMAR.test(scale)) return false;
  const magnitude = BigInt(scale);
  return magnitude >= BigInt(ROUND_SCALE_MIN) && magnitude <= BigInt(ROUND_SCALE_MAX);
}

/** Compares two exact decimals (the integer promotes exactly to numeric). */
function compareDecimals(a: Decimal, b: Decimal): number {
  const [alignedA, alignedB] = align(a, b);
  if (alignedA.unscaled < alignedB.unscaled) return -1;
  if (alignedA.unscaled > alignedB.unscaled) return 1;
  return 0;
}

/** The exact scalar's comparison (the canonical integer stands its
 * canonical numeric form, so both parse as decimals). */
function compareScalars(a: string, b: string): number {
  return compareDecimals(parseDecimal(a)!, parseDecimal(b)!);
}

export type { Decimal, LiteralCheck };
export {
  DIVISION_SCALE,
  INTEGER_MIN,
  INTEGER_MAX,
  NUMERIC_MAX_DIGITS,
  NUMERIC_MAX_SCALE,
  ROUND_SCALE_MAX,
  ROUND_SCALE_MIN,
  checkIntegerLiteral,
  checkNumericLiteral,
  compareDecimals,
  compareScalars,
  decimalArithmetic,
  decimalDivision,
  decimalRound,
  integerArithmetic,
  isCanonicalInteger,
  isCanonicalNumeric,
  isCanonicalScalar,
  isRoundScaleInBounds,
  normalize,
  parseDecimal,
  toCanonical,
};
