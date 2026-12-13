import { BridgeError } from "docblocks-react-ui";
import { isCanonicalInteger, isCanonicalNumeric } from "docblocks-react-ui/formula";

type ExactNumberType = "integer" | "numeric";

function validateExactNumber(type: ExactNumberType, value: unknown, code: "invalid_filter" | "validation"): void {
  const grammar = type === "integer" ? /^(?:0|-?[1-9][0-9]*)$/ : /^(?:0|-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?)$/;
  if (typeof value !== "string" || !grammar.test(value) || /[\r\n]/.test(value) || value === "-0") {
    throw new BridgeError(code, "Invalid exact number.", { details: { reason: "invalid_scalar" } });
  }
  if (!(type === "integer" ? isCanonicalInteger(value) : isCanonicalNumeric(value))) {
    throw new BridgeError(code, "Exact number exceeds its domain.", { details: { reason: "numeric_overflow" } });
  }
}

function exactNumberText(type: ExactNumberType, value: unknown): string {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else if (typeof value === "number" && Number.isFinite(value)) {
    text = String(value);
    const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(text);
    if (match) {
      const digits = match[2]! + (match[3] ?? "");
      const point = match[2]!.length + parseInt(match[4]!, 10);
      text =
        match[1] +
        (point <= 0
          ? `0.${"0".repeat(-point)}${digits}`
          : point >= digits.length
            ? digits + "0".repeat(point - digits.length)
            : `${digits.slice(0, point)}.${digits.slice(point)}`);
    }
  } else {
    throw new BridgeError("protocol_mismatch", "Stored number is not representable in the exact profile.");
  }
  try {
    validateExactNumber(type, text, "validation");
  } catch {
    throw new BridgeError("protocol_mismatch", "Stored number is not representable in the exact profile.");
  }
  return text;
}

export { exactNumberText, validateExactNumber };
