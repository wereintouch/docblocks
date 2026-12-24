import { describe, expect, it } from "vitest";

import type { Expr, FormulaFunctionId } from "../src/database/bridge/extensions/formulas";
import { parseFormulaText } from "../src/database/formula";
import type { FormulaParserDiagnosticCode, ParseFormulaTextOptions } from "../src/database/formula";

const OPTIONS: ParseFormulaTextOptions = {
  fields: [
    { name: "a", columnId: "col-a" },
    { name: "b", columnId: "col-b" },
    { name: "name", columnId: "col-name" },
    { name: "total", columnId: "col-total" },
    { name: "Total cost", columnId: "col-cost" },
    { name: "Сумма", columnId: "col-sum" },
    { name: "12items", columnId: "col-items" },
    { name: "𐐀", columnId: "col-letter" },
    { name: "Unit\nprice (%)", columnId: "col-price" },
    { name: "add", columnId: "col-add" },
    { name: "true", columnId: "col-true" },
  ],
  registryFunctions: ["add", "if", "is_empty", "round", "eq"],
};

const field = (columnId: string): Expr => ({ kind: "field", columnId });
const call = (fn: FormulaFunctionId, ...args: Expr[]): Expr => ({ kind: "call", fn, args });

const CALL_CASES: [string, Expr, string[]][] = [
  ["add(a, b)", call("add", field("col-a"), field("col-b")), ["a", "b"]],
  [
    'if(is_empty(name), "n", name)',
    call("if", call("is_empty", field("col-name")), { kind: "literal", type: "text", value: "n" }, field("col-name")),
    ["name"],
  ],
  ["round(total, 2)", call("round", field("col-total"), { kind: "literal", type: "integer", value: "2" }), ["total"]],
  ["add \n ( )", call("add"), []],
  ["add(a, a, b)", call("add", field("col-a"), field("col-a"), field("col-b")), ["a", "b"]],
  ["add(a, `a`)", call("add", field("col-a"), field("col-a")), ["a"]],
  ["add(b, a, b)", call("add", field("col-b"), field("col-a"), field("col-b")), ["b", "a"]],
  [
    "eq(2024-01-01, 2024-01-01T00:00:00Z)",
    call(
      "eq",
      { kind: "literal", type: "date", value: "2024-01-01" },
      { kind: "literal", type: "timestamptz", value: "2024-01-01T00:00:00Z" }
    ),
    [],
  ],
];

const MAX_DECIMAL = `${"9".repeat(872)}.${"1".repeat(128)}`;

const LITERAL_CASES = [
  ["'12'", "text", "12"],
  ['"true"', "text", "true"],
  ["'a\\nb'", "text", "a\\nb"],
  ["true", "boolean", true],
  ["false", "boolean", false],
  ["0", "integer", "0"],
  ["-42", "integer", "-42"],
  ["-9223372036854775808", "integer", "-9223372036854775808"],
  ["9223372036854775807", "integer", "9223372036854775807"],
  ["-0.125", "numeric", "-0.125"],
  ["123.45", "numeric", "123.45"],
  [MAX_DECIMAL, "numeric", MAX_DECIMAL],
  ["2000-02-29", "date", "2000-02-29"],
  ["2024-02-29", "date", "2024-02-29"],
  ["2024-01-01T00:00:00Z", "timestamptz", "2024-01-01T00:00:00Z"],
  ["2024-01-01T00:00:00.123456+05:30", "timestamptz", "2024-01-01T00:00:00.123456+05:30"],
  ["0001-01-01T00:01:00+00:01", "timestamptz", "0001-01-01T00:01:00+00:01"],
  ["9999-12-31T23:59:59.999999Z", "timestamptz", "9999-12-31T23:59:59.999999Z"],
] as const;

const ERROR_CASES: [string, FormulaParserDiagnosticCode, number][] = [
  ["add(a,", "syntax", 6],
  ["add(a,,b)", "syntax", 6],
  ["add(a, b))", "syntax", 9],
  ["add(a,)", "syntax", 6],
  ["a,b", "syntax", 1],
  ["1+2", "syntax", 1],
  ["a - b", "syntax", 2],
  ["-a", "syntax", 0],
  ["-0", "invalid_literal", 0],
  ["007", "invalid_literal", 0],
  ["-9223372036854775809", "invalid_literal", 0],
  ["9223372036854775808", "invalid_literal", 0],
  [" 1.20", "invalid_literal", 1],
  ["00.1", "invalid_literal", 0],
  [".5", "invalid_literal", 0],
  ["1.5.3", "invalid_literal", 0],
  [`9${MAX_DECIMAL}`, "invalid_literal", 0],
  [`0.${"1".repeat(129)}`, "invalid_literal", 0],
  ["1900-02-29", "invalid_literal", 0],
  ["2023-02-29", "invalid_literal", 0],
  ["2024-13-01", "invalid_literal", 0],
  ["0000-01-01", "invalid_literal", 0],
  ["2024-1-01", "invalid_literal", 0],
  ["2024-01-01T24:00:00Z", "invalid_literal", 0],
  ["2024-01-01T01:00:60Z", "invalid_literal", 0],
  ["2024-01-01T00:00:00.1234567Z", "invalid_literal", 0],
  ["2024-01-01T00:00:00", "invalid_literal", 0],
  ["2024-01-01t00:00:00z", "invalid_literal", 0],
  ["2024-01-01T00:00:00+24:00", "invalid_literal", 0],
  ["0001-01-01T00:00:00+00:01", "invalid_literal", 0],
  ["9999-12-31T23:59:00-00:01", "invalid_literal", 0],
  ["'unterminated", "syntax", 0],
  ["'line\nbreak'", "syntax", 0],
  ['"a\\"b"', "syntax", 4],
  ["`unterminated", "syntax", 0],
  ["cos(1)", "unknown_function", 0],
  ["cosine(1)", "unknown_function", 0],
  ["mul(1)", "unknown_function", 0],
  ["true()", "unknown_function", 0],
  ["add", "unknown_function", 0],
  ["add(a, missing)", "unknown_field", 7],
  ["`Total Cost`", "unknown_field", 0],
  ["", "syntax", 0],
  [" \t\n", "syntax", 3],
];

const FIELD_CASES = [
  ["a", "a", "col-a"],
  ["`Total cost`", "Total cost", "col-cost"],
  ["Сумма", "Сумма", "col-sum"],
  ["12items", "12items", "col-items"],
  ["𐐀", "𐐀", "col-letter"],
  ["`Unit\nprice (%)`", "Unit\nprice (%)", "col-price"],
  ["`add`", "add", "col-add"],
  ["`true`", "true", "col-true"],
];

describe("parseFormulaText", () => {
  it.each(CALL_CASES)("parses %s as a call and reports fields in appearance order", (input, expr, fieldsUsed) => {
    expect(parseFormulaText(input, OPTIONS)).toEqual({ ok: true, expr, fieldsUsed });
  });

  it.each(LITERAL_CASES)("parses %s as %s without field dependencies", (input, type, value) => {
    expect(parseFormulaText(input, OPTIONS)).toEqual({
      ok: true,
      expr: { kind: "literal", type, value },
      fieldsUsed: [],
    });
  });

  it.each(FIELD_CASES)("resolves %s by its exact field name", (input, name, columnId) => {
    expect(parseFormulaText(input, OPTIONS)).toEqual({ ok: true, expr: field(columnId), fieldsUsed: [name] });
  });

  it.each(ERROR_CASES)("rejects %j with %s at offset %i", (input, code, position) => {
    expect(parseFormulaText(input, OPTIONS)).toMatchObject({ ok: false, diagnostics: [{ code, position }] });
  });

  it.each([
    ["cos(1)", "cos"],
    ["cosine(1)", "cosine"],
    ["add(a, missing)", "missing"],
    ["`Total Cost`", "Total Cost"],
  ])("names the unresolved identifier in %s", (input, name) => {
    expect(parseFormulaText(input, OPTIONS)).toMatchObject({
      ok: false,
      diagnostics: [{ message: expect.stringContaining(`"${name}"`) }],
    });
  });

  it("parses ten nested calls", () => {
    const depth = 10;
    const expr = Array.from({ length: depth }).reduce<Expr>((inner) => call("round", inner), field("col-total"));
    expect(parseFormulaText(`${"round(".repeat(depth)}total${")".repeat(depth)}`, OPTIONS)).toEqual({
      ok: true,
      expr,
      fieldsUsed: ["total"],
    });
  });

  it("parses a 500-character text literal without truncating it", () => {
    const value = "x".repeat(500);
    expect(parseFormulaText(`"${value}"`, OPTIONS)).toEqual({
      ok: true,
      expr: { kind: "literal", type: "text", value },
      fieldsUsed: [],
    });
  });
});
