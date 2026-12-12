type FormulaTokenKind = "identifier" | "quoted_field" | "text" | "scalar" | "syntax" | "end" | "(" | ")" | ",";

interface FormulaToken {
  kind: FormulaTokenKind;
  value: string;
  position: number;
}

const FORMULA_LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

function createFormulaScanner(input: string): () => FormulaToken {
  const whitespace = /\s*/y;
  const identifier = /[\p{L}\p{N}_]+/uy;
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
    if (ch === "'" || ch === '"' || ch === "`") {
      const start = ++cursor;
      for (; cursor < input.length; cursor++) {
        const current = input.charAt(cursor);
        if (current === ch) {
          const value = input.slice(start, cursor);
          cursor++;
          return { kind: ch === "`" ? "quoted_field" : "text", value, position };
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
      return { kind: "scalar", value: input.slice(position, cursor), position };
    }
    if (word) {
      cursor += word.length;
      return { kind: "identifier", value: word, position };
    }

    cursor++;
    return { kind: "syntax", value: "Unexpected character.", position };
  };
}

export { createFormulaScanner };
export type { FormulaToken };
