import type {
  ImportIssue,
  ImportLocation,
  ImportPreview,
  ImportPreviewRange,
  ImportSampleRow,
  ImportSampleValue,
  ImportSheet,
} from "docblocks-react-ui";

import type { UNCACHED } from "./constants";

type SourceCell = ImportSampleValue | typeof UNCACHED | undefined;

interface GridRecord {
  row: number;
  /** Zero-based physical column positions, including sparse cells. */
  cells: SourceCell[];
  dateColumns?: ReadonlySet<number>;
}

interface ImportSelection {
  sheet: ImportSheet | null;
  range: ImportPreviewRange;
  fields: { key: string; label: string }[];
  records: {
    location: ImportLocation;
    cells: SourceCell[];
    nativeNumbers?: ReadonlyMap<string, number>;
    dateColumns?: ReadonlySet<number>;
  }[];
}

interface ImportPlan {
  preview: ImportPreview;
  rows: ImportSampleRow[];
  /** Selected data row numbers, including gaps for rejected records. */
  positions: number[];
  issues: ImportIssue[];
}

interface ImportSession {
  ownerId: string;
  canImport: boolean;
}

export type { GridRecord, ImportPlan, ImportSelection, ImportSession, SourceCell };
