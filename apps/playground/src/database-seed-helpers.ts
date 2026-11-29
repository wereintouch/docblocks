/**
 * The demo tables' seed helpers (harness-only): the deterministic table
 * id's derivation, the idempotent table / column / row upserts over the
 * persistent bridge — the seed's convergence stand (a standing table /
 * column / row adopts; the missing one is created).
 */
import type { CellMap, Column, DatabaseBridge } from "docblocks-react-ui";

import { newMutationContext } from "./persistent-bridge";

/** The deterministic table id (the reference bridge's derivation — the
 *  reload's adoption depends on it: the doc's `tableId` references stand
 *  the id's survival). */
function tableIdOf(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "table";
  return `table-${slug}`;
}

/** The demo's column spec (the create's input minus the bridge-owned `id`
 *  / `revision` — the helper stands the position / the nullability). */
interface DemoColumnSpec {
  name: string;
  type: string;
  reference?: {
    kind: "enum" | "row";
    tableId: string;
    many: boolean;
    /** The consumer-declared catalog columns (the enum's label / color). */
    displayColumnId?: string;
    colorColumnId?: string;
  };
  /** The system role (the consumer's id / created / updated column — the
   *  value stands the row's own system field, the column is read-only). */
  system?: "id" | "created" | "updated";
}

/** The seed's upsert helpers over one bridge (the idempotent convergence:
 *  the standing table / column / row adopts, the missing one is created). */
interface SeedHelpers {
  ensureTable(name: string, system?: boolean): Promise<string>;
  ensureColumn(tableId: string, spec: DemoColumnSpec): Promise<Column>;
  ensureRows(
    tableId: string,
    identifyColumnId: string,
    wanted: Array<{ key: string; cells: CellMap }>
  ): Promise<Record<string, string>>;
}

/** The seed's helpers over the bridge (the closures stand the bridge's
 *  reads / the writes; see `SeedHelpers`). */
function createSeedHelpers(bridge: DatabaseBridge): SeedHelpers {
  // The adoption over the deterministic id (the create stands the fresh
  // table; the unknown id's rejection is the create's stand).
  const ensureTable = async (name: string, system = false): Promise<string> => {
    const id = tableIdOf(name);
    try {
      await bridge.describeTable(id);
      return id;
    } catch {
      // the unknown table: the create's stand
    }
    const receipt = await bridge.createTable({ name, ...(system ? { system: true } : {}) }, newMutationContext());
    return receipt.result.id;
  };

  // The standing column adopts by the name (the create's refusal — the
  // peer tab's concurrent seed or the standing column already stands it —
  // re-reads the column over the fresh describe).
  const ensureColumn = async (tableId: string, spec: DemoColumnSpec): Promise<Column> => {
    const { columns } = await bridge.describeTable(tableId);
    const standing = columns.find((entry) => entry.name === spec.name);
    if (standing !== undefined) {
      // The legacy / the ref-less standing column adopts the enum's
      // reference — the update's adoption (the concurrent echo's refusal
      // stands the column's reference anyway).
      if (spec.reference !== undefined) {
        const current = standing.reference;
        if (current?.kind !== spec.reference.kind || current?.tableId !== spec.reference.tableId) {
          try {
            await bridge.updateColumn(tableId, standing.id, { reference: spec.reference }, newMutationContext());
          } catch {
            // the concurrent adoption's refusal: the column stands the ref anyway
          }
        }
      }
      return standing;
    }
    try {
      const receipt = await bridge.createColumn(
        tableId,
        {
          column: {
            name: spec.name,
            type: spec.type,
            position: columns.length,
            // A system column's value always exists (the row's own field).
            nullable: spec.system === undefined,
            ...(spec.reference !== undefined ? { reference: spec.reference } : {}),
            ...(spec.system !== undefined ? { system: spec.system } : {}),
          },
        },
        newMutationContext()
      );
      return receipt.result;
    } catch {
      const { columns: fresh } = await bridge.describeTable(tableId);
      const adopted = fresh.find((entry) => entry.name === spec.name);
      if (adopted === undefined) {
        throw new Error(`The column "${spec.name}" could not be ensured over the table "${tableId}".`);
      }
      return adopted;
    }
  };

  // The rows' idempotent upsert: a standing row adopts by its identifying
  // cell's value, the missing rows create over one atomic batch (the fresh
  // snapshot stands the fresh allocations' ids).
  const ensureRows = async (
    tableId: string,
    identifyColumnId: string,
    wanted: Array<{ key: string; cells: CellMap }>
  ): Promise<Record<string, string>> => {
    const before = await bridge.snapshotTable(tableId, {});
    const standing = new Set<string>();
    for (const row of before.page.rows) {
      const value = row.cells[identifyColumnId];
      if (typeof value === "string") standing.add(value);
    }
    const missing = wanted.filter((entry) => !standing.has(entry.key));
    if (missing.length > 0) {
      await bridge.batchRows(
        tableId,
        { ops: missing.map((entry) => ({ op: "create", row: entry.cells, beforeRowId: null })) },
        newMutationContext()
      );
    }
    const after = await bridge.snapshotTable(tableId, {});
    const ids: Record<string, string> = {};
    for (const row of after.page.rows) {
      const value = row.cells[identifyColumnId];
      if (typeof value === "string") ids[value] = row.id;
    }
    return ids;
  };

  return { ensureTable, ensureColumn, ensureRows };
}

export { createSeedHelpers, tableIdOf };
export type { DemoColumnSpec, SeedHelpers };
