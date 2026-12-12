import type { BridgeColumn, ConversionOption, ConversionTarget } from "../../bridge";

const CONVERSION_TYPE_LABELS = {
  text: "columnTypes.text",
  integer: "columnTypes.integer",
  numeric: "columnTypes.decimal",
  boolean: "columnTypes.checkbox",
  date: "columnTypes.date",
  timestamptz: "columnTypes.datetime",
  enum: "columnTypes.enum",
} as const satisfies Record<ConversionTarget["type"], string>;

function conversionSource(column: BridgeColumn): string {
  if (column.system || column.computed || column.formula || column.refKind === "row") return "";
  if (column.refKind === "enum") return column.refMany ? "multiEnum" : "enum";
  return Object.hasOwn(CONVERSION_TYPE_LABELS, column.type) ? column.type : "";
}

function conversionTargetKey({ type, many }: ConversionTarget): string {
  return type === "enum" && many ? "multiEnum" : type;
}

function conversionTypeLabel(target: ConversionTarget) {
  return target.type === "enum" && target.many ? "columnTypes.multiEnum" : CONVERSION_TYPE_LABELS[target.type];
}

function conversionTargetOptions(source: string, options: readonly ConversionOption[]): ConversionOption[] {
  const targets = new Map<string, ConversionOption>();
  for (const option of options) {
    const key = conversionTargetKey(option);
    if (!supportsPair(source, key)) continue;
    // An unsupported entry takes precedence if the bridge sends the same target twice.
    if (!targets.has(key) || option.policy === "unsupported") targets.set(key, option);
  }
  return [...targets.values()];
}

function conversionNeedsTimezone(source: string, target: string | undefined): boolean {
  return (source === "date" && target === "timestamptz") || (source === "timestamptz" && target === "date");
}

function supportsPair(source: string, target: string): boolean {
  if (conversionNeedsTimezone(source, target)) return true;
  if (source === "text" || target === "text") {
    const other = source === "text" ? target : source;
    return ["integer", "numeric", "boolean", "date", "timestamptz", "enum"].includes(other);
  }
  return (
    (source === "integer" && target === "numeric") ||
    (source === "numeric" && target === "integer") ||
    (source === "enum" && target === "multiEnum") ||
    (source === "multiEnum" && target === "enum")
  );
}

export { conversionNeedsTimezone, conversionSource, conversionTargetKey, conversionTargetOptions, conversionTypeLabel };
