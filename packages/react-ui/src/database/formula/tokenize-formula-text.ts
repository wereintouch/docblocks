type FormulaTokenKind =
  | "identifier"
  | "quoted_field"
  | "field_id"
  | "text"
  | "scalar"
  | "typed_null"
  | "whole_numeric"
  | "syntax"
  | "end"
  | "("
  | ")"
  | ",";

interface FormulaToken {
  kind: FormulaTokenKind;
  value: string;
  position: number;
}

const FORMULA_LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

function createFormulaScanner(input: string): () => FormulaToken {
  const whitespace = /\s*/y;
  const identifier = /[\p{L}\p{N}_]+/uy;
  const typeSuffix = /:([\p{L}\p{N}_]+)/uy;
  const jsonString = /"(?:[^"\\]|\\[\s\S])*"/y;
  const temporalPrefix = /-?[0-9]+-[0-9]+-/y;
  // Lowercase separators stay in the candidate so they are rejected as invalid literals.
  const temporalRun = /[0-9TtZz:.+-]+/y;
  const numberRun = /[0-9][0-9.]*|\.[0-9][0-9.]*/y;
  let cursor = 0;

  return () => {
    whitespace.lastIndex = cursor;
    whitespace.test(input);
    cursor = whitespace.lastIndex;
    const position = cursor;
    const ch = input[cursor];

    if (ch === undefined) return { kind: "end", value: "", position };
    if (ch === "(" || ch === ")" || ch === ",") {
      cursor++;
      return { kind: ch, value: ch, position };
    }
    if ((ch === "e" || ch === "@") && input[cursor + 1] === '"') {
      // Only the prefixed form interprets escapes; ordinary quotes treat backslashes literally.
      jsonString.lastIndex = ++cursor;
      const raw = jsonString.exec(input)?.[0];
      if (raw !== undefined) {
        cursor = jsonString.lastIndex;
        try {
          const value: unknown = JSON.parse(raw);
          if (typeof value === "string") return { kind: ch === "@" ? "field_id" : "text", value, position };
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          return { kind: "syntax", value: "Invalid JSON string.", position };
        }
      }
      return { kind: "syntax", value: "Unterminated JSON string.", position };
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      const start = ++cursor;
      for (; cursor < input.length; cursor++) {
        const current = input.charAt(cursor);
        if (current === ch) {
          if (ch === "`" && input[cursor + 1] === "`") {
            cursor++;
            continue;
          }
          const value = input.slice(start, cursor++);
          if (ch === "`") return { kind: "quoted_field", value: value.replaceAll("``", "`"), position };
          return { kind: "text", value, position };
        }
        if (ch !== "`" && FORMULA_LINE_TERMINATOR.test(current)) break;
      }
      return {
        kind: "syntax",
        value: ch === "`" ? "Unterminated field name." : "Unterminated text literal.",
        position,
      };
    }

    // A temporal candidate owns the full run, including digits after the date and offset separators.
    temporalPrefix.lastIndex = cursor;
    if (temporalPrefix.test(input)) {
      temporalRun.lastIndex = cursor;
      temporalRun.test(input);
      cursor = temporalRun.lastIndex;
      return { kind: "scalar", value: input.slice(position, cursor), position };
    }

    identifier.lastIndex = cursor;
    const word = identifier.exec(input)?.[0] ?? "";
    numberRun.lastIndex = cursor + (ch === "-" ? 1 : 0);
    const number = numberRun.exec(input)?.[0];
    // Digit-only tokens are literals; a longer name such as 12items is an identifier.
    if (number && number.length >= word.length) {
      cursor = numberRun.lastIndex;
      const value = input.slice(position, cursor);
      typeSuffix.lastIndex = cursor;
      if (!number.includes(".") && typeSuffix.exec(input)?.[1] === "numeric") {
        cursor = typeSuffix.lastIndex;
        return { kind: "whole_numeric", value, position };
      }
      return { kind: "scalar", value, position };
    }
    if (word) {
      cursor += word.length;
      typeSuffix.lastIndex = cursor;
      const type = word === "null" ? typeSuffix.exec(input)?.[1] : undefined;
      if (type !== undefined) {
        cursor = typeSuffix.lastIndex;
        return { kind: "typed_null", value: type, position };
      }
      return { kind: "identifier", value: word, position };
    }

    cursor++;
    return { kind: "syntax", value: "Unexpected character.", position };
  };
}

export { createFormulaScanner, FORMULA_LINE_TERMINATOR };
export type { FormulaToken };
