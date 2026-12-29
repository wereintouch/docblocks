/** Maps flat grid settings to wire attributes and rebases history patches on the current column. */
import type { BridgeColumn, Column, ColumnCreateInput, ColumnResetKey, ColumnUpdatePatch } from "../bridge";
import type { ColumnSettingsPatch, RatingSettingsInverse } from "./models";
import { ratingInverseOf, ratingPatchOf, ratingUndoPatchOf } from "./rating-patch";
import { columnToGrid } from "./utils";

const NUMBER_KEYS = ["decimals", "thousands", "prefix", "suffix", "allowNegative"] as const;
const OPTIONAL_REFERENCE_KEYS = [
  ["refDisplayColumn", "displayColumnId"],
  ["refColorColumn", "colorColumnId"],
  ["refJunctionTable", "junctionTableId"],
] as const;
const COLUMN_SETTING_KEYS = [
  "operators",
  "refKind",
  "refTableId",
  "refMany",
  ...OPTIONAL_REFERENCE_KEYS.map(([setting]) => setting),
  ...NUMBER_KEYS,
] as const satisfies readonly (keyof ColumnSettingsPatch)[];

type ColumnSettingKey = (typeof COLUMN_SETTING_KEYS)[number];

interface ColumnSettingsInverse {
  values: ColumnSettingsPatch;
  absent: ReadonlySet<ColumnSettingKey>;
  numberDisplayWasAbsent: boolean;
  createdReference?: Column["reference"];
  rating?: RatingSettingsInverse;
}

function overlayNumberDisplay(current: Column["numberDisplay"], patch: ColumnSettingsPatch): Column["numberDisplay"] {
  const display = { ...current };
  const set = <Key extends (typeof NUMBER_KEYS)[number]>(key: Key): boolean => {
    const value = patch[key];
    if (value === undefined) return false;
    display[key] = value;
    return true;
  };
  let changed = false;
  for (const key of NUMBER_KEYS) if (set(key)) changed = true;
  return changed ? display : undefined;
}

/** The fresh column's wire spec: the flat reference / number fields map to
 *  the wire's nested shapes. The fresh id is bridge-assigned (the grid's
 *  draft id stands the form's local stand, never the wire's identity), so
 *  the spec carries no id / revision; an enum's catalog ids stand absent
 *  (the create's `enumOptions` create them). */
function columnSpecOf(column: BridgeColumn, position: number): ColumnCreateInput["column"] {
  const spec: ColumnCreateInput["column"] = {
    name: column.name,
    type: column.type,
    ...(column.rating && { rating: { ...column.rating } }),
    position,
    // A boolean cell is never null (the always-a-checkbox stand); a system
    // role's value always exists (the row's own field).
    nullable: column.system === undefined && column.type !== "boolean",
    ...(column.system !== undefined ? { system: column.system } : {}),
    ...(column.operators !== undefined ? { operators: [...column.operators] } : {}),
  };
  if (column.refKind !== undefined) {
    // The enum catalog's ids are consumer-assigned (the create's
    // `enumOptions` create the dictionary): the reference stands no tableId
    // until the consumer returns one.
    spec.reference = {
      kind: column.refKind,
      ...(column.refTableId !== undefined ? { tableId: column.refTableId } : {}),
      many: column.refMany === true,
      ...(column.refDisplayColumn !== undefined ? { displayColumnId: column.refDisplayColumn } : {}),
      ...(column.refColorColumn !== undefined ? { colorColumnId: column.refColorColumn } : {}),
      ...(column.refJunctionTable !== undefined ? { junctionTableId: column.refJunctionTable } : {}),
    };
  }
  const numberDisplay = overlayNumberDisplay(undefined, column);
  if (numberDisplay !== undefined) spec.numberDisplay = numberDisplay;
  return spec;
}

/** The grid patch's wire stand: the operators stand the override, the
 *  reference fields merge over the current column's reference, the flat
 *  number fields merge over the current `numberDisplay`. `null` = the
 *  patch stands no wire change (the write is a no-op). */
function columnPatchOf(current: Column, patch: ColumnSettingsPatch): ColumnUpdatePatch | null {
  const wirePatch: ColumnUpdatePatch = {};
  const rating = patch.rating === undefined ? undefined : ratingPatchOf(current.rating, patch.rating);
  if (rating !== undefined) wirePatch.rating = rating;
  if (patch.operators !== undefined) wirePatch.operators = [...patch.operators];
  if (
    patch.refKind !== undefined ||
    patch.refTableId !== undefined ||
    patch.refMany !== undefined ||
    Object.hasOwn(patch, "refDisplayColumn") ||
    patch.refColorColumn !== undefined ||
    patch.refJunctionTable !== undefined
  ) {
    wirePatch.reference = {
      ...current.reference,
      kind: patch.refKind ?? current.reference?.kind ?? "row",
      tableId: patch.refTableId ?? current.reference?.tableId ?? "",
      many: patch.refMany ?? current.reference?.many ?? false,
      ...(patch.refDisplayColumn !== undefined ? { displayColumnId: patch.refDisplayColumn } : {}),
      ...(patch.refColorColumn !== undefined ? { colorColumnId: patch.refColorColumn } : {}),
      ...(patch.refJunctionTable !== undefined ? { junctionTableId: patch.refJunctionTable } : {}),
    };
    if (Object.hasOwn(patch, "refDisplayColumn") && patch.refDisplayColumn === undefined) {
      delete wirePatch.reference.displayColumnId;
    }
  }
  const numberDisplay = overlayNumberDisplay(current.numberDisplay, patch);
  if (numberDisplay !== undefined) wirePatch.numberDisplay = numberDisplay;
  return Object.keys(wirePatch).length > 0 ? wirePatch : null;
}

function columnInverseOf(
  current: Column,
  patch: ColumnSettingsPatch,
  wirePatch: ColumnUpdatePatch,
  canReset: boolean
): ColumnSettingsInverse | null {
  // Replacing an existing object can remove nested keys without clearing the whole attribute.
  const numberDisplayWasAbsent = current.numberDisplay === undefined;
  const createdReference = current.reference === undefined ? wirePatch.reference : undefined;
  if (
    !canReset &&
    ((wirePatch.operators !== undefined && current.operators === undefined) ||
      (wirePatch.numberDisplay !== undefined && numberDisplayWasAbsent) ||
      (wirePatch.rating !== undefined && current.rating === undefined) ||
      createdReference !== undefined)
  ) {
    return null;
  }
  const previous = columnToGrid(current);
  const values: ColumnSettingsPatch = {};
  const absent = new Set<ColumnSettingKey>();
  const capture = <Key extends ColumnSettingKey>(key: Key) => {
    if (patch[key] === undefined && !(key === "refDisplayColumn" && Object.hasOwn(patch, key))) return;
    const value = previous[key];
    if (value === undefined) absent.add(key);
    else values[key] = value;
  };
  COLUMN_SETTING_KEYS.forEach(capture);
  const rating = wirePatch.rating === undefined ? undefined : ratingInverseOf(current.rating, wirePatch.rating);
  return { values, absent, numberDisplayWasAbsent, createdReference, rating };
}

/** A nested replacement is rebuilt from the fresh column, so only edited keys are removed. */
function columnUndoPatchOf(current: Column, inverse: ColumnSettingsInverse): ColumnUpdatePatch | null {
  const { values, absent, numberDisplayWasAbsent, createdReference } = inverse;
  const patch = columnPatchOf(current, values) ?? {};
  const clear: ColumnResetKey[] = [];
  if (inverse.rating !== undefined) {
    const rating = ratingUndoPatchOf(current.rating, inverse.rating);
    if (rating === null) clear.push("rating");
    else if (rating !== undefined) patch.rating = rating;
  }
  if (absent.has("operators") && current.operators !== undefined) clear.push("operators");

  const absentNumberKeys = NUMBER_KEYS.filter((key) => absent.has(key));
  const display = patch.numberDisplay ?? current.numberDisplay;
  if (display !== undefined && absentNumberKeys.some((key) => Object.hasOwn(display, key))) {
    const remaining = { ...display };
    for (const key of absentNumberKeys) delete remaining[key];
    if (numberDisplayWasAbsent && Object.keys(remaining).length === 0) {
      delete patch.numberDisplay;
      clear.push("numberDisplay");
    } else patch.numberDisplay = remaining;
  }

  const reference = patch.reference ?? current.reference;
  if (reference !== undefined) {
    const remaining = { ...reference };
    let changed = false;
    for (const [setting, key] of OPTIONAL_REFERENCE_KEYS) {
      if (!absent.has(setting) || !Object.hasOwn(remaining, key)) continue;
      delete remaining[key];
      changed = true;
    }
    const { kind, tableId, many, ...siblings } = remaining;
    // Required reference attributes stay with any peer-owned settings that still need the relation.
    if (
      createdReference !== undefined &&
      Object.keys(siblings).length === 0 &&
      kind === createdReference.kind &&
      tableId === createdReference.tableId &&
      many === createdReference.many
    ) {
      delete patch.reference;
      clear.push("reference");
    } else if (changed) patch.reference = remaining;
  }
  if (clear.length > 0) patch.clear = clear;
  return Object.keys(patch).length > 0 ? patch : null;
}

export { columnInverseOf, columnPatchOf, columnSpecOf, columnUndoPatchOf };
export type { ColumnSettingsInverse };
