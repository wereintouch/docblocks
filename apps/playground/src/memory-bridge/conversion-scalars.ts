import type { Column, FormulaScalarType } from "docblocks-react-ui";
import {
  isCanonicalDate,
  isCanonicalInteger,
  isCanonicalNumeric,
  normalizeTimestamptz,
} from "docblocks-react-ui/formula";

import { dateAtMidnight, dateOfMidnight, timezoneFormatter } from "./conversion-timezone";

const SCALAR_TARGETS = {
  text: ["integer", "numeric", "boolean", "date", "timestamptz"],
  integer: ["text", "numeric"],
  numeric: ["text", "integer"],
  boolean: ["text"],
  date: ["text", "timestamptz"],
  timestamptz: ["text", "date"],
} as const satisfies Record<FormulaScalarType, readonly FormulaScalarType[]>;

const DECIMAL = /^([+-]?)([0-9]+)(?:\.([0-9]+))?$(?![\s\S])/;
const OFFSET_SUFFIX = /(?:Z|[+-]\d{2}:\d{2})$(?![\s\S])/;

type Scalar = string | boolean;
type ScalarCast = { before: Scalar; value: Scalar } | { reason: string };
type ScalarConverter = (raw: unknown) => ScalarCast;

function isConversionScalar(type: string): type is FormulaScalarType {
  return Object.hasOwn(SCALAR_TARGETS, type);
}

function scalarConversionTargets(column: Column): readonly FormulaScalarType[] {
  const { type, system, reference, formula } = column;
  return system === undefined && reference === undefined && formula === undefined && isConversionScalar(type)
    ? SCALAR_TARGETS[type]
    : [];
}

function normalizeTextDecimal(raw: string, integer: boolean): string | undefined {
  const match = DECIMAL.exec(raw);
  if (match === null) return undefined;
  const [, sign, whole, fraction = ""] = match;
  if (whole === undefined || (integer && fraction !== "")) return undefined;
  const digits = whole.replace(/^0+(?=[0-9])/, "");
  let end = fraction.length;
  while (end > 0 && fraction[end - 1] === "0") end--;
  const decimal = fraction.slice(0, end);
  const magnitude = decimal === "" ? digits : `${digits}.${decimal}`;
  return sign === "-" && magnitude !== "0" ? `-${magnitude}` : magnitude;
}

/** Expands the shortest decimal of an already stored classic number; exact strings never pass through Number. */
function classicDecimal(value: number): string {
  const text = Math.abs(value).toString();
  const [mantissa = "", exponent] = text.split("e");
  if (exponent === undefined) return String(value);
  const [whole = "", fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  const unsigned =
    point <= 0
      ? `0.${"0".repeat(-point)}${digits}`
      : point >= digits.length
        ? digits.padEnd(point, "0")
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return value < 0 ? `-${unsigned}` : unsigned;
}

function conversionDate(value: string): boolean {
  return value.length === 10 && isCanonicalDate(value);
}

function conversionInstant(value: string): string | undefined {
  return OFFSET_SUFFIX.test(value) ? normalizeTimestamptz(value) : undefined;
}

function sourceScalar(type: FormulaScalarType, raw: unknown): Scalar | undefined {
  switch (type) {
    case "text":
      return typeof raw === "string" ? raw : undefined;
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    case "date":
      return typeof raw === "string" && conversionDate(raw) ? raw : undefined;
    case "timestamptz":
      return typeof raw === "string" ? conversionInstant(raw) : undefined;
    case "integer":
    case "numeric": {
      const digits =
        typeof raw === "string"
          ? raw
          : typeof raw === "number" && (type === "integer" ? Number.isSafeInteger(raw) : Number.isFinite(raw))
            ? classicDecimal(raw)
            : undefined;
      if (digits === undefined || !DECIMAL.test(digits)) return undefined;
      return (type === "integer" ? isCanonicalInteger(digits) : isCanonicalNumeric(digits)) ? digits : undefined;
    }
  }
}

function castScalarTarget(
  source: FormulaScalarType,
  target: FormulaScalarType,
  before: Scalar,
  zone: Intl.DateTimeFormat | undefined
): { value: Scalar } | { reason: string } {
  const text = String(before);
  switch (target) {
    case "text":
      return { value: text };
    case "integer": {
      const digits = source === "text" ? normalizeTextDecimal(text, true) : text;
      if (digits === undefined || digits.includes(".")) return { reason: "invalid_integer" };
      return isCanonicalInteger(digits) ? { value: digits } : { reason: "numeric_overflow" };
    }
    case "numeric": {
      const digits = source === "text" ? normalizeTextDecimal(text, false) : text;
      if (digits === undefined) return { reason: "invalid_numeric" };
      return isCanonicalNumeric(digits) ? { value: digits } : { reason: "numeric_overflow" };
    }
    case "boolean":
      return text === "true" || text === "false" ? { value: text === "true" } : { reason: "invalid_boolean" };
    case "date":
      if (zone !== undefined) return dateOfMidnight(text, zone);
      return conversionDate(text) ? { value: text } : { reason: "invalid_date" };
    case "timestamptz": {
      if (zone !== undefined) return dateAtMidnight(text, zone);
      const value = conversionInstant(text);
      return value === undefined ? { reason: "invalid_timestamptz" } : { value };
    }
  }
}

function scalarConverter(source: FormulaScalarType, target: FormulaScalarType, timezone?: string): ScalarConverter {
  const zone =
    (source === "date" && target === "timestamptz") || (source === "timestamptz" && target === "date")
      ? timezoneFormatter(timezone)
      : undefined;
  return (raw) => {
    const before = sourceScalar(source, raw);
    if (before === undefined) return { reason: "invalid_scalar" };
    const cast = castScalarTarget(source, target, before, zone);
    return "reason" in cast ? cast : { before, value: cast.value };
  };
}

export { isConversionScalar, scalarConversionTargets, scalarConverter };
export type { ScalarConverter };
