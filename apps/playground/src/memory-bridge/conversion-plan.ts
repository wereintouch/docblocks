import type { Column, ConversionOption, ConversionTarget } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { catalogOptionLabels, liveConversionOptionIds, planNewConversionCatalog } from "./conversion-enum-catalog";
import type { EnumReference } from "./conversion-enum-catalog";
import { isConversionScalar, scalarConversionTargets, scalarConverter } from "./conversion-scalars";
import type { MemoryBridgeCore } from "./core";
import type { MemoryTable } from "./models";

type ConversionCast = { before: unknown; value: unknown } | { reason: string };
type ConversionConverter = (raw: unknown) => ConversionCast;

interface ConversionPlan {
  target: Column;
  convert: ConversionConverter;
  isCurrent?: () => boolean;
  publishCatalog?: () => void;
}

function conversionOptions(column: Column): ConversionOption[] {
  if (column.system !== undefined || column.formula !== undefined) return [];
  const reference = column.reference;
  if (reference?.kind === "enum") {
    const cardinality = { type: "enum", many: !reference.many, policy: "strict" } as const;
    return reference.many ? [cardinality] : [{ type: "text", policy: "strict" }, cardinality];
  }
  const targets: ConversionOption[] = scalarConversionTargets(column).map((type) => ({ type, policy: "strict" }));
  if (column.type === "text" && reference === undefined) targets.push({ type: "enum", many: false, policy: "strict" });
  return targets;
}

function columnAfterConversion(source: Column, type: Column["type"], reference?: EnumReference): Column {
  const column = { ...source, type };
  delete column.operators;
  if (type !== "integer" && type !== "numeric") delete column.numberDisplay;
  if (type !== "rating") delete column.rating;
  if (reference === undefined) delete column.reference;
  else column.reference = reference;
  return column;
}

function catalogIsCurrent(core: MemoryBridgeCore, reference: EnumReference, catalog: MemoryTable | undefined) {
  const head = catalog?.headSeq;
  return () => core.tables.get(reference.tableId) === catalog && catalog?.headSeq === head;
}

function enumCardinalityConverter(ids: ReadonlySet<string>, many: boolean): ConversionConverter {
  return (raw) => {
    if (many) {
      return typeof raw === "string" && ids.has(raw)
        ? { before: raw, value: [raw] }
        : { reason: "invalid_enum_option" };
    }
    if (!Array.isArray(raw)) return { reason: "invalid_enum_option" };
    if (raw.length > 1) return { reason: "multiple_enum_options" };
    if (raw.length === 0) return { before: raw, value: null };
    const id: unknown = raw[0];
    return typeof id === "string" && ids.has(id) ? { before: raw, value: id } : { reason: "invalid_enum_option" };
  };
}

function planConversion(
  core: MemoryBridgeCore,
  table: MemoryTable,
  source: Column,
  target: ConversionTarget,
  timezone?: string
): ConversionPlan {
  const option = conversionOptions(source).find(
    ({ type, many }) =>
      type === target?.type &&
      (type === "enum" ? many === (target.many === undefined ? false : target.many) : target.many === undefined)
  );
  if (option !== undefined) {
    const reference = source.reference;
    if (reference?.kind === "enum") {
      const catalog = core.tables.get(reference.tableId);
      const isCurrent = catalogIsCurrent(core, reference, catalog);
      if (option.type === "enum") {
        const many = option.many === true;
        return {
          target: columnAfterConversion(source, source.type, { ...reference, many }),
          convert: enumCardinalityConverter(catalog === undefined ? new Set() : liveConversionOptionIds(catalog), many),
          isCurrent,
        };
      }
      const labels = catalogOptionLabels(catalog, reference);
      return {
        target: columnAfterConversion(source, "text"),
        convert: (raw) => {
          const label = typeof raw === "string" ? labels.get(raw) : undefined;
          return label == null ? { reason: "invalid_enum_option" } : { before: raw, value: label };
        },
        isCurrent,
      };
    }
    if (option.type === "enum") {
      const catalog = planNewConversionCatalog(core, table, source);
      return {
        target: columnAfterConversion(source, "text", catalog.reference),
        convert: (raw) =>
          typeof raw === "string" ? { before: raw, value: catalog.optionId(raw) } : { reason: "invalid_enum_label" },
        isCurrent: catalog.isCurrent,
        publishCatalog: catalog.publish,
      };
    }
    if (isConversionScalar(source.type)) {
      return {
        target: columnAfterConversion(source, option.type),
        convert: scalarConverter(source.type, option.type, timezone),
      };
    }
  }
  throw new BridgeError("validation", "This conversion target is not supported.", {
    details: { reason: "unsupported_conversion" },
  });
}

export { conversionOptions, planConversion };
export type { ConversionConverter, ConversionPlan };
