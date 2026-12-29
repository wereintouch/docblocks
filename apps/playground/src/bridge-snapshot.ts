import type { Column, RowWire } from "docblocks-react-ui";

import { isRatingSettingsValid, isSpecialCellValid, specialColumnType } from "./memory-bridge/special-columns";

const SNAPSHOT_SCHEMA_VERSION = 1;
const LEGACY_TYPE_PREFIX = "legacy:";
const STORAGE_KEY = "docblocks-playground-bridge-v2";
const BACKUP_STORAGE_KEY = `${STORAGE_KEY}-backup`;
const ISO_INSTANT = /^(?:\d{4}|[+-]\d{6})-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;

interface SnapshotTable {
  id: string;
  name: string;
  system?: boolean;
  columns: Column[];
  rows: RowWire[];
  schemaVersion?: typeof SNAPSHOT_SCHEMA_VERSION;
  /** Older snapshots contain only live records, without allocator high-water marks. */
  nextRowSeq?: number;
  nextColumnSeq?: number;
  revisionCounter?: number;
  revision?: string;
  schemaRevision?: string;
}

interface SnapshotInput {
  tables: readonly unknown[];
}

interface Snapshot extends SnapshotInput {
  tables: (SnapshotTable & { schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION })[];
}

type StoredSnapshot = { storage: Storage; raw: string | null; snapshot?: SnapshotInput };
type UncheckedSnapshotColumn = Omit<Column, "rating"> & { rating?: unknown };
type UncheckedSnapshotTable = Omit<SnapshotTable, "columns"> & { columns: UncheckedSnapshotColumn[] };

function isSnapshotRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSnapshotCounter(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSnapshotReference(value: unknown): boolean {
  return (
    isSnapshotRecord(value) &&
    (value.kind === "row" || value.kind === "enum") &&
    typeof value.tableId === "string" &&
    typeof value.many === "boolean" &&
    [value.displayColumnId, value.colorColumnId, value.junctionTableId].every(
      (id) => id === undefined || typeof id === "string"
    )
  );
}

function isSnapshotNumberDisplay(value: unknown): boolean {
  return (
    isSnapshotRecord(value) &&
    (value.decimals === undefined ||
      (typeof value.decimals === "number" && Number.isInteger(value.decimals) && value.decimals >= 0)) &&
    [value.thousands, value.allowNegative].every((flag) => flag === undefined || typeof flag === "boolean") &&
    [value.prefix, value.suffix].every((text) => text === undefined || typeof text === "string")
  );
}

function isSnapshotColumn(value: unknown): value is UncheckedSnapshotColumn {
  return (
    isSnapshotRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.type === "string" &&
    value.type !== "" &&
    typeof value.revision === "string" &&
    isSnapshotCounter(value.position) &&
    typeof value.nullable === "boolean" &&
    (value.operators === undefined ||
      (Array.isArray(value.operators) && value.operators.every((op) => typeof op === "string"))) &&
    (value.reference === undefined || isSnapshotReference(value.reference)) &&
    (value.system === undefined || value.system === "id" || value.system === "created" || value.system === "updated") &&
    (value.numberDisplay === undefined || isSnapshotNumberDisplay(value.numberDisplay))
  );
}

function isSnapshotScalar(value: unknown): boolean {
  return value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

function isJsonCell(value: unknown, depth = 0): boolean {
  if (isSnapshotScalar(value)) return true;
  if (depth >= 256) return false;
  if (Array.isArray(value)) return value.every((item) => isJsonCell(item, depth + 1));
  return isSnapshotRecord(value) && Object.values(value).every((item) => isJsonCell(item, depth + 1));
}

function isSnapshotRow(value: unknown, jsonIds: ReadonlySet<string>): value is RowWire {
  return (
    isSnapshotRecord(value) &&
    typeof value.id === "string" &&
    typeof value.revision === "string" &&
    Number.isFinite(value.orderKey) &&
    isSnapshotRecord(value.cells) &&
    Object.entries(value.cells).every(([id, cell]) =>
      jsonIds.has(id)
        ? isJsonCell(cell)
        : isSnapshotScalar(cell) || (Array.isArray(cell) && cell.every(isSnapshotScalar))
    ) &&
    [value.createdAt, value.updatedAt].every(
      (instant) =>
        instant === undefined ||
        (typeof instant === "string" && ISO_INSTANT.test(instant) && Number.isFinite(Date.parse(instant)))
    )
  );
}

/** Only native JSON fields admit nested objects and arrays. */
function isSnapshotTable(value: unknown): value is UncheckedSnapshotTable {
  if (!isSnapshotRecord(value) || !Array.isArray(value.columns) || !value.columns.every(isSnapshotColumn)) return false;
  const jsonIds = new Set(value.columns.filter((column) => column.type === "json").map((column) => column.id));
  return (
    typeof value.id === "string" &&
    value.id !== "" &&
    typeof value.name === "string" &&
    (value.schemaVersion === undefined || value.schemaVersion === SNAPSHOT_SCHEMA_VERSION) &&
    (value.system === undefined || typeof value.system === "boolean") &&
    [value.nextRowSeq, value.nextColumnSeq, value.revisionCounter].every(
      (count) => count === undefined || isSnapshotCounter(count)
    ) &&
    [value.revision, value.schemaRevision].every(
      (revision) => revision === undefined || typeof revision === "string"
    ) &&
    Array.isArray(value.rows) &&
    value.rows.every((row) => isSnapshotRow(row, jsonIds))
  );
}

function readSnapshotTable(value: unknown): SnapshotTable | undefined {
  if (!isSnapshotTable(value)) return undefined;
  const columns: Column[] = [];
  for (const saved of value.columns) {
    const specialType = specialColumnType(saved);
    if (
      isRatingSettingsValid(saved) &&
      (specialType === undefined ||
        saved.formula !== undefined ||
        value.rows.every((row) => isSpecialCellValid(saved, row.cells[saved.id])))
    ) {
      columns.push(saved);
      continue;
    }
    if (value.schemaVersion !== undefined) return undefined;
    // Legacy custom types could reuse a special name. Preserve their cells under an opaque type.
    const column: Column = { ...saved, rating: undefined };
    delete column.rating;
    if (specialType !== undefined) column.type = `${LEGACY_TYPE_PREFIX}${specialType}`;
    columns.push(column);
  }
  return { ...value, columns };
}

function loadSnapshot(): StoredSnapshot | undefined {
  let storage: Storage;
  let raw: string | null;
  try {
    storage = window.localStorage;
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    // A session that cannot read the source must not overwrite it.
    return undefined;
  }
  if (raw === null) return { storage, raw };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { storage, raw };
  }
  const snapshot = isSnapshotRecord(value) && Array.isArray(value.tables) ? { tables: value.tables } : undefined;
  return { storage, raw, snapshot };
}

/** Keep the original bytes and never replace a different backup. */
function backupSnapshot(storage: Storage, raw: string): boolean {
  try {
    const backup = storage.getItem(BACKUP_STORAGE_KEY);
    if (backup !== null && backup !== raw) return false;
    if (storage.getItem(STORAGE_KEY) !== raw) return false;
    if (backup === null) storage.setItem(BACKUP_STORAGE_KEY, raw);
    return storage.getItem(BACKUP_STORAGE_KEY) === raw && storage.getItem(STORAGE_KEY) === raw;
  } catch {
    // Leave the source untouched if the backup cannot be verified.
    return false;
  }
}

export { SNAPSHOT_SCHEMA_VERSION, STORAGE_KEY, backupSnapshot, loadSnapshot, readSnapshotTable };
export type { Snapshot, SnapshotInput, SnapshotTable };
