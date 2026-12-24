import type { BridgeError } from "../errors";
import type { MutationContext } from "../event-types";
import type { EnumOptionInput, Id, TableRef } from "../wire-types";

type ImportEncoding = "utf-8" | "windows-1251";

interface ImportSheet {
  id: Id;
  name: string;
}

/** Grid coordinates are one-based and inclusive. Data starts after the last header row. */
type ImportHeader =
  { kind: "auto" } | { kind: "header"; firstRow: number; lastRow: number } | { kind: "noHeader"; firstDataRow: number };

interface ImportGridRange {
  header: ImportHeader;
  /** Omitted column bounds use the available columns. */
  firstColumn?: number;
  lastColumn?: number;
  /** Omitted means through the last available row. */
  lastDataRow?: number;
}

/** Logical import types; the adapter maps them to its storage types. */
type ImportColumnType = "text" | "integer" | "numeric" | "boolean" | "date" | "timestamptz" | "json" | "enum";

interface ImportColumnOverride {
  /** Identifies the source column independently of its display name. */
  sourceKey: string;
  name?: string;
  type?: ImportColumnType;
  /** A skipped column does not participate in validation. */
  skip?: boolean;
}

/** Settings apply to the entire selected range, not just the sample. */
type ImportSettings = {
  timezone?: string;
  dateFormat?: string;
  /** Omit for inference. Provide at most one override per source key. */
  overrides?: ImportColumnOverride[];
} & (
  | {
      format: "csv";
      range: ImportGridRange;
      encoding: ImportEncoding;
      /** A single character; omit for automatic delimiter detection. */
      delimiter?: string;
    }
  | { format: "xlsx"; sheet: Id; range: ImportGridRange }
  | { format: "json" }
);

/**
 * All advertised limits are inclusive and apply together. Exceeding a byte limit rejects with
 * `payload_too_large` (`max_file_bytes` or `max_expanded_bytes`); exceeding a logical limit rejects
 * with `limit_exceeded` (`max_rows`, `max_columns` or `max_cells`). These reasons are safe to display.
 */
interface ImportLimits {
  /** Uploaded file bytes; at most 20 MiB. */
  maxFileBytes: number;
  /** Adapter-advertised decompressed byte budget across archive entries; count actual streamed bytes. */
  maxExpandedBytes: number;
  /** At most 50,000 data rows. */
  maxRows: number;
  /** At most 200 columns. */
  maxColumns: number;
  /** At most 1,000,000 cells. */
  maxCells: number;
}

interface StagedImport {
  sourceId: Id;
  /** Empty for formats without sheets. */
  sheets: ImportSheet[];
  defaults: ImportSettings;
  limits: ImportLimits;
}

/** The evaluated range, with automatic header detection resolved. */
type ImportPreviewRange =
  | {
      kind: "grid";
      header: Exclude<ImportHeader, { kind: "auto" }>;
      firstColumn: number;
      lastColumn: number;
      /** Null if the range has no data rows. */
      lastDataRow: number | null;
    }
  | {
      kind: "json";
      /** Zero-based inclusive bounds; the last index is null for an empty array. */
      firstIndex: number;
      lastIndex: number | null;
    };

interface ImportColumn {
  sourceKey: string;
  name: string;
  type: ImportColumnType;
  /** Effective nullability at publication. A two-state boolean target reports false. */
  nullable: boolean;
  skip: boolean;
  /** Enum options derived from unique source values after an explicit enum selection. */
  enumOptions?: EnumOptionInput[];
}

/** One-based XLSX rows or physical CSV record start lines; JSON indices are zero-based. Fields identify source columns. */
type ImportLocation =
  { kind: "grid"; sheet: Id | null; row: number; field?: string } | { kind: "json"; index: number; key?: string };

/** Projected integer and numeric cells use canonical decimal strings; native JSON numbers remain numbers. */
type ImportSampleValue = string | number | boolean | null | ImportSampleValue[] | { [key: string]: ImportSampleValue };

interface ImportSampleRow {
  location: ImportLocation;
  /** Values keyed by source key. Omit an absent key; keep an explicit null as a present key. */
  cells: Partial<Record<string, ImportSampleValue>>;
}

interface ImportIssue {
  location: ImportLocation;
  /** Stable, safe reason code for display. */
  reason: string;
  /** An invalid nullable cell becomes null in a retained row. Discarded rows report only row-rejection issues. */
  disposition: "skipCell" | "skipRow";
}

interface ImportTotals {
  /** Projected in a preview; actual for a succeeded job. */
  createdRows: number;
  skippedRows: number;
  /** Counts skipped cells in retained rows only. */
  skippedCells: number;
}

interface ImportPreview {
  previewId: Id;
  /** Null for formats without sheets. */
  sheet: ImportSheet | null;
  range: ImportPreviewRange;
  columns: ImportColumn[];
  sample: ImportSampleRow[];
  /** Counts cover the full range even when the returned sample is bounded. */
  totals: ImportTotals & { dataRows: number };
  issues: ImportIssue[];
}

interface StartImportInput {
  /** Issued by the client before sending the request. */
  jobId: Id;
  previewId: Id;
  name: string;
}

/** Serializable failure information; excludes the underlying Error or cause. */
type ImportJobError = Pick<BridgeError, "code" | "message" | "path" | "retryAfter" | "details">;

/** A job is scoped to its creator. Only a committed import returns a table reference. */
type ImportJob = {
  jobId: Id;
  processed: number;
  total: number;
  totals: ImportTotals;
} & (
  | { state: "queued" | "running" | "cancelled"; tableRef?: never; error?: never }
  | { state: "succeeded"; tableRef: TableRef; error?: never }
  | { state: "failed"; tableRef?: never; error?: ImportJobError }
);

interface ImportIssuesPage {
  items: ImportIssue[];
  /** Opaque continuation; null on the last page. */
  nextCursor: string | null;
}

/**
 * Sources, previews, jobs and issue pages are private to the authenticated creator. Missing and
 * foreign resources reject identically with `not_found` and no reason. Deny a visible operation
 * without the import grant with `forbidden`. Failure or cancellation before commit publishes no table.
 */
interface ImportJobsExtension {
  /** File staging uses its own upload limits, separate from ordinary bridge request and frame limits. */
  stageImport(file: File, requestId: Id): Promise<StagedImport>;
  previewImport(sourceId: Id, settings: ImportSettings): Promise<ImportPreview>;
  /** An expired preview must be refreshed explicitly. Recover a lost reply using the same job ID. */
  startImport(input: StartImportInput, ctx: MutationContext): Promise<ImportJob>;
  getImport(jobId: Id): Promise<ImportJob>;
  /** Returns the current caller's active and recent imports. */
  listImports(): Promise<ImportJob[]>;
  /** Before commit, cancels atomically; after commit, returns the succeeded job unchanged. */
  cancelImport(jobId: Id, ctx: MutationContext): Promise<ImportJob>;
  /** Omit the cursor for the first page. */
  readImportIssues(jobId: Id, cursor?: string): Promise<ImportIssuesPage>;
}

export type {
  ImportColumn,
  ImportColumnOverride,
  ImportColumnType,
  ImportEncoding,
  ImportGridRange,
  ImportHeader,
  ImportIssue,
  ImportIssuesPage,
  ImportJob,
  ImportJobError,
  ImportJobsExtension,
  ImportLimits,
  ImportLocation,
  ImportPreview,
  ImportPreviewRange,
  ImportSampleRow,
  ImportSampleValue,
  ImportSettings,
  ImportSheet,
  ImportTotals,
  StagedImport,
  StartImportInput,
};
