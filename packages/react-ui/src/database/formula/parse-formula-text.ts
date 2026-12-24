import type { Expr, FormulaFunctionId, FormulaLiteral, FormulaScalarType } from "../bridge";
import type {
  FormulaParseDiagnostic,
  FormulaParseResult,
  FormulaParserDiagnosticCode,
  FormulaParserField,
  ParseFormulaTextOptions,
} from "./models";
import { createFormulaScanner } from "./tokenize-formula-text";
import type { FormulaToken } from "./tokenize-formula-text";

interface FormulaCallFrame {
  kind: "call";
  fn: FormulaFunctionId;
  args: Expr[];
}

interface FormulaFieldLookup {
  byName: ReadonlyMap<string, FormulaParserField>;
  byId: ReadonlyMap<string, FormulaParserField>;
}

const FORMULA_SCALAR_TYPES = {
  boolean: true,
  date: true,
  integer: true,
  numeric: true,
  text: true,
  timestamptz: true,
} satisfies Record<FormulaScalarType, true>;

const FORMULA_MIN_INTEGER = -9223372036854775808n;
const FORMULA_MAX_INTEGER = 9223372036854775807n;
const FORMULA_MAX_INTEGER_DIGITS = 19;
const FORMULA_MAX_NUMERIC_DIGITS = 1000;
const FORMULA_MAX_NUMERIC_SCALE = 128;
const FORMULA_MIN_YEAR = 1;
const FORMULA_MAX_YEAR = 9999;
const FORMULA_INTEGER = /^(?:0|-?[1-9][0-9]*)$/;
const FORMULA_NUMERIC = /^-?(?:0|[1-9][0-9]*)\.[0-9]+$/;
const FORMULA_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const FORMULA_TIMESTAMP =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$/;

function isFormulaScalarType(value: string): value is FormulaScalarType {
  return Object.hasOwn(FORMULA_SCALAR_TYPES, value);
}

function formulaDigitCount(value: string) {
  return value.length - (value.startsWith("-") ? 1 : 0);
}

function isFormulaDate(value: string): boolean {
  if (!FORMULA_DATE.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // ISO parsing can roll an invalid day into the next month.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, value.length) === value;
}

function parseFormulaScalar(value: string): FormulaLiteral | undefined {
  if (FORMULA_INTEGER.test(value) && formulaDigitCount(value) <= FORMULA_MAX_INTEGER_DIGITS) {
    const integer = BigInt(value);
    if (integer >= FORMULA_MIN_INTEGER && integer <= FORMULA_MAX_INTEGER) {
      return { kind: "literal", type: "integer", value };
    }
  }
  // Trailing fractional zeros give the same decimal more than one spelling.
  if (FORMULA_NUMERIC.test(value) && !value.endsWith("0")) {
    const scale = value.length - value.indexOf(".") - 1;
    if (formulaDigitCount(value) - 1 <= FORMULA_MAX_NUMERIC_DIGITS && scale <= FORMULA_MAX_NUMERIC_SCALE) {
      return { kind: "literal", type: "numeric", value };
    }
  }
  if (isFormulaDate(value)) return { kind: "literal", type: "date", value };
  if (FORMULA_TIMESTAMP.test(value) && isFormulaDate(value.split("T", 1)[0] ?? "")) {
    // An offset can move a valid local date outside the representable UTC year range.
    const utcYear = new Date(value).getUTCFullYear();
    if (utcYear >= FORMULA_MIN_YEAR && utcYear <= FORMULA_MAX_YEAR) {
      return { kind: "literal", type: "timestamptz", value };
    }
  }
  return undefined;
}

function formulaDiagnostic(
  token: FormulaToken,
  message: string,
  code: FormulaParserDiagnosticCode = "syntax"
): FormulaParseDiagnostic {
  return { code, message: token.kind === "syntax" ? token.value : message, position: token.position };
}

function parseFormulaAtom(
  token: FormulaToken,
  fn: FormulaFunctionId | undefined,
  fields: FormulaFieldLookup,
  fieldsUsed: Set<string>
): Expr | FormulaParseDiagnostic {
  const { kind, value } = token;
  switch (kind) {
    case "text":
      return { kind: "literal", type: "text", value };
    case "scalar":
      return parseFormulaScalar(value) ?? formulaDiagnostic(token, "Invalid scalar literal.", "invalid_literal");
    case "typed_null":
      return isFormulaScalarType(value)
        ? { kind: "literal", type: value, value: null }
        : formulaDiagnostic(token, "Invalid null literal type.", "invalid_literal");
    case "whole_numeric":
      return FORMULA_INTEGER.test(value) && formulaDigitCount(value) <= FORMULA_MAX_NUMERIC_DIGITS
        ? { kind: "literal", type: "numeric", value }
        : formulaDiagnostic(token, "Invalid numeric literal.", "invalid_literal");
    case "identifier":
    case "quoted_field":
    case "field_id": {
      if (kind === "identifier") {
        if (fn) return formulaDiagnostic(token, `Function "${fn}" requires parentheses.`, "unknown_function");
        if (value === "true" || value === "false") return { kind: "literal", type: "boolean", value: value === "true" };
      }
      const field = (kind === "field_id" ? fields.byId : fields.byName).get(value);
      if (field === undefined) return formulaDiagnostic(token, `Unknown field "${value}".`, "unknown_field");
      fieldsUsed.add(field.name);
      return { kind: "field", columnId: field.columnId };
    }
    case "syntax":
    case "end":
    case "(":
    case ")":
    case ",":
      return formulaDiagnostic(token, "Expected an expression.");
  }
}

function parseFormulaText(input: string, options: ParseFormulaTextOptions): FormulaParseResult {
  const byName = new Map<string, FormulaParserField>();
  const byId = new Map<string, FormulaParserField>();
  for (const field of options.fields) {
    if (!byName.has(field.name)) byName.set(field.name, field);
    if (!byId.has(field.columnId)) byId.set(field.columnId, field);
  }
  const fields: FormulaFieldLookup = { byName, byId };
  const functions = new Map<string, FormulaFunctionId>(options.registryFunctions.map((fn) => [fn, fn]));
  const fieldsUsed = new Set<string>();
  // Open calls live on an explicit stack so nested text does not consume the JavaScript call stack.
  const calls: FormulaCallFrame[] = [];
  const scan = createFormulaScanner(input);
  let token = scan();

  while (true) {
    const primary = token;
    token = scan();
    const fn = primary.kind === "identifier" ? functions.get(primary.value) : undefined;
    let expr: Expr;
    if (primary.kind === "identifier" && token.kind === "(") {
      if (!fn) {
        return {
          ok: false,
          diagnostics: [formulaDiagnostic(primary, `Unknown function "${primary.value}".`, "unknown_function")],
        };
      }
      const call: FormulaCallFrame = { kind: "call", fn, args: [] };
      token = scan();
      if (token.kind !== ")") {
        calls.push(call);
        continue;
      }
      expr = call;
      token = scan();
    } else {
      const atom = parseFormulaAtom(primary, fn, fields, fieldsUsed);
      if ("code" in atom) return { ok: false, diagnostics: [atom] };
      expr = atom;
    }

    while (true) {
      const call = calls.at(-1);
      if (!call) {
        if (token.kind === "end") return { ok: true, expr, fieldsUsed: [...fieldsUsed] };
        return { ok: false, diagnostics: [formulaDiagnostic(token, "Expected the end of the formula.")] };
      }
      call.args.push(expr);
      if (token.kind === ",") {
        token = scan();
        break;
      }
      if (token.kind !== ")") {
        return { ok: false, diagnostics: [formulaDiagnostic(token, "Expected a comma or closing parenthesis.")] };
      }
      calls.pop();
      expr = call;
      token = scan();
    }
  }
}

export { isFormulaScalarType, parseFormulaText };
