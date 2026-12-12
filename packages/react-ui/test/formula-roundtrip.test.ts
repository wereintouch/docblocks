import { describe, expect, it } from "vitest";

import type { Expr, FormulaLiteral } from "../src/database/bridge";
import { formatFormulaText, parseFormulaText } from "../src/database/formula";
import type { ParseFormulaTextOptions } from "../src/database/formula";

const OPTIONS: ParseFormulaTextOptions = {
  fields: [
    { name: "Total", columnId: "total-id" },
    { name: "`Unit`` cost`", columnId: "cost-id" },
    { name: "true", columnId: "flag-id" },
    { name: "Repeated", columnId: "first-id" },
    { name: "Repeated", columnId: 'second\\"id' },
    { name: "", columnId: "unlabeled-id" },
    { name: "Line\rbreak", columnId: "cr-id" },
    { name: "Line\nbreak", columnId: "lf-id" },
  ],
  registryFunctions: ["add", "if", "is_empty", "round"],
};

const SCALARS: [FormulaLiteral["type"], FormulaLiteral["value"], string][] = [
  ["integer", "-9223372036854775808", "-9223372036854775808"],
  ["integer", "9223372036854775807", "9223372036854775807"],
  ["numeric", "-123456789012345678901234.125", "-123456789012345678901234.125"],
  ["numeric", "2", "2:numeric"],
  ["numeric", "0", "0:numeric"],
  ["numeric", "-2", "-2:numeric"],
  ["numeric", "9".repeat(1000), `${"9".repeat(1000)}:numeric`],
  ["date", "2024-02-29", "2024-02-29"],
  ["timestamptz", "2024-01-01T00:00:00.123456+05:30", "2024-01-01T00:00:00.123456+05:30"],
  ["boolean", true, "true"],
  ["boolean", false, "false"],
  ["integer", null, "null:integer"],
  ["numeric", null, "null:numeric"],
  ["text", null, "null:text"],
  ["boolean", null, "null:boolean"],
  ["date", null, "null:date"],
  ["timestamptz", null, "null:timestamptz"],
];

const ARBITRARY_TEXT = `both ' and " quotes, \\, \r\n\t\u0000\u2028\u2029\uD800`;
const TEXTS = [
  ["", '""'],
  ["literal\\n and trailing\\", '"literal\\n and trailing\\"'],
  ['double"quote', `'double"quote'`],
  ["line\nfeed", String.raw`e"line\nfeed"`],
  [ARBITRARY_TEXT, `e${JSON.stringify(ARBITRARY_TEXT)}`],
] as const;

const FIELD_CASES = [
  ["total-id", "`Total`", "Total"],
  ["cost-id", "```Unit```` cost```", "`Unit`` cost`"],
  ["flag-id", "`true`", "true"],
  ["first-id", '@"first-id"', "Repeated"],
  ['second\\"id', `@${JSON.stringify('second\\"id')}`, "Repeated"],
  ["unlabeled-id", '@"unlabeled-id"', ""],
  ["cr-id", '@"cr-id"', "Line\rbreak"],
  ["lf-id", "`Line\nbreak`", "Line\nbreak"],
];

describe("formula text codec", () => {
  it.each(SCALARS)("preserves the literal type %s and exact value %j", (type, value, expected) => {
    const expr = { kind: "literal", type, value };
    const parsed = parseFormulaText(expected, OPTIONS);
    expect(parsed).toEqual({ ok: true, expr, fieldsUsed: [] });
    if (parsed.ok) expect(formatFormulaText(parsed.expr, OPTIONS.fields)).toBe(expected);
  });

  it.each(TEXTS)("roundtrips text %j without changing its characters", (value, expected) => {
    const expr: Expr = { kind: "literal", type: "text", value };
    const text = formatFormulaText(expr, OPTIONS.fields);
    expect(text).toBe(expected);
    expect(parseFormulaText(text, OPTIONS)).toEqual({ ok: true, expr, fieldsUsed: [] });
  });

  it.each(FIELD_CASES)("roundtrips field ID %j", (columnId, expected, name) => {
    const expr: Expr = { kind: "field", columnId };
    const text = formatFormulaText(expr, OPTIONS.fields);
    expect(text).toBe(expected);
    expect(parseFormulaText(text, OPTIONS)).toEqual({ ok: true, expr, fieldsUsed: [name] });
  });

  it("roundtrips nested calls in argument order", () => {
    const expr: Expr = {
      kind: "call",
      fn: "if",
      args: [
        { kind: "call", fn: "is_empty", args: [{ kind: "field", columnId: "total-id" }] },
        { kind: "literal", type: "numeric", value: null },
        {
          kind: "call",
          fn: "add",
          args: [
            { kind: "field", columnId: "first-id" },
            { kind: "literal", type: "numeric", value: "2" },
          ],
        },
      ],
    };
    const text = formatFormulaText(expr, OPTIONS.fields);
    expect(text).toBe('if(is_empty(`Total`), null:numeric, add(@"first-id", 2:numeric))');
    expect(parseFormulaText(text, OPTIONS)).toEqual({ ok: true, expr, fieldsUsed: ["Total", "Repeated"] });
  });

  it("roundtrips deeply nested calls without using the JavaScript call stack", () => {
    const depth = 10_000;
    const text = `${"round(".repeat(depth)}round()${")".repeat(depth)}`;
    const parsed = parseFormulaText(text, OPTIONS);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(formatFormulaText(parsed.expr, OPTIONS.fields)).toBe(text);
  });

  it("keeps bare names and first-match duplicate labels unchanged", () => {
    const options = { ...OPTIONS, fields: [...OPTIONS.fields, { name: "null", columnId: "null-id" }] };
    expect(parseFormulaText("null", options)).toEqual({
      ok: true,
      expr: { kind: "field", columnId: "null-id" },
      fieldsUsed: ["null"],
    });
    expect(parseFormulaText("`Repeated`", options)).toEqual({
      ok: true,
      expr: { kind: "field", columnId: "first-id" },
      fieldsUsed: ["Repeated"],
    });
  });

  it("retains a dangling ID in text without treating it as a valid field", () => {
    const text = formatFormulaText({ kind: "field", columnId: "missing-id" }, OPTIONS.fields);
    expect(text).toBe('@"missing-id"');
    expect(parseFormulaText(text, OPTIONS)).toMatchObject({
      ok: false,
      diagnostics: [{ code: "unknown_field", position: 0 }],
    });
  });

  it.each(['@"Total"', "`total-id`", '@"missing-id"'])("does not resolve %s using the other field lookup", (text) => {
    expect(parseFormulaText(text, OPTIONS)).toMatchObject({
      ok: false,
      diagnostics: [{ code: "unknown_field", position: 0 }],
    });
  });

  it.each(["null:unknown", "-0:numeric", "01:numeric", `${"9".repeat(1001)}:numeric`])(
    "rejects malformed or out-of-range new literal %s",
    (text) => {
      expect(parseFormulaText(text, OPTIONS)).toMatchObject({
        ok: false,
        diagnostics: [{ code: "invalid_literal", position: 0 }],
      });
    }
  );

  it.each([String.raw`e"bad\q"`, String.raw`@"bad\q"`, 'e"unfinished', '@"unfinished'])(
    "rejects malformed JSON string %s",
    (text) => {
      expect(parseFormulaText(text, OPTIONS)).toMatchObject({
        ok: false,
        diagnostics: [{ code: "syntax", position: 0 }],
      });
    }
  );
});
