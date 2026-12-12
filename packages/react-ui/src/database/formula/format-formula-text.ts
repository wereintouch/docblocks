import type { Expr, FormulaLiteral } from "../bridge";
import type { FormulaParserField } from "./models";
import { FORMULA_LINE_TERMINATOR } from "./tokenize-formula-text";

function formatFormulaLiteral(literal: FormulaLiteral): string {
  const { type, value } = literal;
  if (value === null) return `null:${type}`;
  if (type === "text") {
    if (!FORMULA_LINE_TERMINATOR.test(value)) {
      if (!value.includes('"')) return `"${value}"`;
      if (!value.includes("'")) return `'${value}'`;
    }
    return `e${JSON.stringify(value)}`;
  }
  if (type === "numeric" && !value.includes(".")) return `${value}:numeric`;
  return String(value);
}

function formatFormulaField(columnId: string, fields: readonly FormulaParserField[]): string {
  const name = fields.find((field) => field.columnId === columnId)?.name;
  // Text inputs normalize carriage returns, so names containing them require an explicit ID.
  if (name && !name.includes("\r") && fields.filter((field) => field.name === name).length === 1) {
    return `\`${name.replaceAll("`", "``")}\``;
  }
  return `@${JSON.stringify(columnId)}`;
}

/** Formats a formula without changing its literals or column IDs. Parsing still validates IDs against the field list. */
function formatFormulaText(expr: Expr, fields: readonly FormulaParserField[]): string {
  const parts: string[] = [];
  // Match the parser's nesting support without consuming the JavaScript call stack.
  const pending: (Expr | string)[] = [expr];
  while (pending.length > 0) {
    const next = pending.pop()!;
    if (typeof next === "string") {
      parts.push(next);
      continue;
    }
    switch (next.kind) {
      case "literal":
        parts.push(formatFormulaLiteral(next));
        break;
      case "field":
        parts.push(formatFormulaField(next.columnId, fields));
        break;
      case "call":
        parts.push(`${next.fn}(`);
        pending.push(")");
        for (let i = next.args.length - 1; i >= 0; i--) {
          pending.push(next.args[i]!);
          if (i > 0) pending.push(", ");
        }
        break;
    }
  }
  return parts.join("");
}

export { formatFormulaText };
