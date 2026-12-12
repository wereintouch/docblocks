import type { DatabaseFilterPayload } from "docblocks-core";

import { BridgeError } from "../bridge";
import type { BridgeColumn, Column, DatabaseBridge, FilterInput, SortInput } from "../bridge";
import type { TableStreamState } from "./table-stream-state";

function hasClassicNumber(filter: FilterInput): boolean {
  return (
    filter.conditions.some(
      ({ value }) =>
        typeof value === "number" || (Array.isArray(value) && value.some((entry) => typeof entry === "number"))
    ) || !!filter.groups?.some(hasClassicNumber)
  );
}

/** Expand the shortest decimal representation of an existing classic operand.
 * New drafts and exact wire values never pass through a JavaScript number. */
function decimalOf(value: unknown): unknown {
  if (typeof value !== "number") return value;
  const [mantissa = "", exponent] = String(Math.abs(value)).split("e");
  if (exponent === undefined) return String(value);
  const digits = mantissa.replace(".", "");
  const point = 1 + Number(exponent);
  const sign = value < 0 ? "-" : "";
  if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
  return sign + digits.padEnd(point, "0");
}

function projectedFilter(
  filter: DatabaseFilterPayload,
  columns: readonly (BridgeColumn | Column)[]
): DatabaseFilterPayload {
  if (!hasClassicNumber(filter)) return filter;
  const ids = new Set(
    columns
      .filter(
        (column) =>
          (column.type === "integer" || column.type === "numeric") &&
          !column.system &&
          !("reference" in column && column.reference) &&
          !("refKind" in column && column.refKind)
      )
      .map(({ id }) => id)
  );
  const convert = (group: DatabaseFilterPayload): DatabaseFilterPayload => ({
    ...group,
    conditions: group.conditions.map((condition) => {
      const { columnId, value } = condition;
      if (!ids.has(columnId) || value === undefined) return condition;
      return { ...condition, value: Array.isArray(value) ? value.map(decimalOf) : decimalOf(value) };
    }),
    ...(group.groups ? { groups: group.groups.map(convert) } : {}),
  });
  return convert(filter);
}

/** Only a saved classic predicate needs a schema before its first projected snapshot. */
async function snapshotForView(
  bridge: DatabaseBridge,
  tableId: string,
  query: { filter?: FilterInput; sort?: SortInput },
  state: Pick<TableStreamState, "expectedProjection" | "descriptionRef">,
  current: () => boolean
) {
  if (!state.expectedProjection) {
    const snapshot = await bridge.snapshotTable(tableId, query);
    if (snapshot.columns.some(({ formula }) => formula !== undefined)) {
      throw new BridgeError("protocol_mismatch", "Computed database columns require an exact projection.");
    }
    return snapshot;
  }
  if (!query.filter || !hasClassicNumber(query.filter)) return bridge.snapshotTable(tableId, query);
  const schema = state.descriptionRef.current ?? (await bridge.describeTable(tableId));
  if (!current()) throw new Error("Superseded database query");
  return bridge.snapshotTable(tableId, { ...query, filter: projectedFilter(query.filter, schema.columns) });
}

export { projectedFilter, snapshotForView };
