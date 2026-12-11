import type { MutationContext, MutationReceipt } from "../event-types";
import type { CellMap, Id, PageSnapshot, Revision } from "../wire-types";
import type { Reversible } from "./history";

type ConversionTarget =
  | { type: "text" | "integer" | "numeric" | "boolean" | "date" | "timestamptz"; many?: never }
  | { type: "enum"; many?: boolean };

type ConversionOption = ConversionTarget & { policy: "strict" | "unsupported"; reason?: string };

interface ConversionOptions {
  targets: readonly ConversionOption[];
  revision: Revision;
}

interface ConversionSample {
  rowId: Id;
  before: CellMap[Id];
  after: CellMap[Id];
}

interface ConversionIssue {
  rowId: Id;
  reason: string;
}

type ConversionDependency =
  { kind: "formula"; columnId: Id; blocking: boolean } | { kind: "filter" | "board"; scope: "common" | "personal" };

interface ConversionPreview {
  previewId: Id;
  columnRevision: Revision;
  asOfSeq: PageSnapshot["asOfSeq"];
  samples: readonly ConversionSample[];
  invalidCount: number;
  issues: readonly ConversionIssue[];
  /** Personal dependencies describe only the caller's own views. */
  dependencies: readonly ConversionDependency[];
}

interface ConversionsExtension {
  getConversionOptions(tableId: Id, columnId: Id): Promise<ConversionOptions>;
  /** Checks the full column. An explicit timezone is required for date/instant conversions. */
  previewConversion(
    tableId: Id,
    columnId: Id,
    input: { target: ConversionTarget; timezone?: string }
  ): Promise<ConversionPreview>;
  /** A rejected, expired, or stale preview commits nothing. */
  applyConversion(
    tableId: Id,
    columnId: Id,
    input: { previewId: Id },
    ctx: MutationContext
  ): Promise<MutationReceipt<Reversible>>;
}

export type {
  ConversionDependency,
  ConversionIssue,
  ConversionOption,
  ConversionOptions,
  ConversionPreview,
  ConversionSample,
  ConversionTarget,
  ConversionsExtension,
};
