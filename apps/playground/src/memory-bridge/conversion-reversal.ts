import type { Column, ConversionDependency, DomainEvent } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";
import { FORMULA_REGISTRY_1, validateFormula } from "docblocks-react-ui/formula";

import { columnLogicalRevision, rememberColumnLogicalRevision } from "./column-lineage";
import { liveConversionOptionIds } from "./conversion-enum-catalog";
import { isConversionScalar } from "./conversion-scalars";
import { formulaColumns, formulaFieldSpecs, usedFieldIds } from "./formula-fields";
import type { MemoryReversal } from "./history";
import type { MemoryTable } from "./models";
import { nextRevision, nowInstant } from "./rows";
import { clone, deepEqual } from "./utils";

type FormulaDependency = Extract<ConversionDependency, { kind: "formula" }>;
type ConvertedCells = ReadonlyMap<string, { before: unknown; after: unknown }>;

function conversionFormulaDependencies(table: MemoryTable, target: Column): FormulaDependency[] {
  const fields = formulaFieldSpecs(table).filter(({ id }) => id !== target.id);
  if (target.reference === undefined && isConversionScalar(target.type)) {
    fields.push({ id: target.id, name: target.name, type: target.type });
  }
  return formulaColumns(table).flatMap((column) => {
    const formula = column.formula!;
    if (!usedFieldIds(formula.expr).has(target.id)) return [];
    const { diagnostics, resultType } = validateFormula({ expr: formula.expr, registry: FORMULA_REGISTRY_1, fields });
    return [
      {
        kind: "formula",
        columnId: column.id,
        blocking:
          formula.registryVersion !== FORMULA_REGISTRY_1.version ||
          diagnostics.length !== 0 ||
          resultType !== column.type,
      },
    ];
  });
}

function inverseConflict(): BridgeError {
  return new BridgeError("conflict", "The converted field has changed since the operation.", {
    details: { reason: "inverse_precondition_failed" },
  });
}

function validateRestoredEnumLinks(
  tables: ReadonlyMap<string, MemoryTable>,
  target: Column,
  cells: ConvertedCells
): void {
  const reference = target.reference;
  if (reference?.kind !== "enum") return;
  const catalog = tables.get(reference.tableId);
  if (catalog === undefined) throw inverseConflict();
  const optionIds = liveConversionOptionIds(catalog);
  const isOption = (value: unknown) => typeof value === "string" && optionIds.has(value);
  for (const { after } of cells.values()) {
    if (after == null) continue;
    if (!(reference.many ? Array.isArray(after) && after.every(isOption) : isOption(after))) throw inverseConflict();
  }
}

function reverseConversion(
  tables: ReadonlyMap<string, MemoryTable>,
  currentRevision: string,
  target: Column,
  targetRevision: string,
  writes: ReadonlyMap<string, number | undefined>,
  cells: ConvertedCells
): MemoryReversal {
  return (table) => {
    const current = table.columns.find(({ id }) => id === target.id);
    if (current === undefined || columnLogicalRevision(table, current) !== currentRevision) throw inverseConflict();
    const reversed = new Map<string, { before: unknown; after: unknown }>();
    for (const row of table.rows) {
      const value = row.cells[target.id];
      const saved = cells.get(row.id);
      if (saved !== undefined) {
        if (row.cellWrites?.[target.id] !== writes.get(row.id) || !deepEqual(value, saved.after))
          throw inverseConflict();
        reversed.set(row.id, { before: saved.after, after: saved.before });
      } else if (current.reference?.many && Array.isArray(value) && value.length === 0 && target.nullable) {
        reversed.set(row.id, { before: value, after: null });
      } else if (value != null) {
        // There is no preimage for a value in a row added after conversion.
        throw inverseConflict();
      }
    }
    validateRestoredEnumLinks(tables, target, reversed);
    if (conversionFormulaDependencies(table, target).some(({ blocking }) => blocking)) throw inverseConflict();
    return commitConversion(tables, table, current, target, reversed, targetRevision);
  };
}

/** Writes only the converted field. Physical row order and deletion state are independent of its type. */
function commitConversion(
  tables: ReadonlyMap<string, MemoryTable>,
  table: MemoryTable,
  current: Column,
  target: Column,
  cells: ConvertedCells,
  targetRevision?: string
) {
  const previous = clone(current);
  const previousRevision = columnLogicalRevision(table, current);
  const column = { ...clone(target), position: current.position, revision: nextRevision(table) };
  const logicalRevision = targetRevision ?? column.revision;
  rememberColumnLogicalRevision(table, column, logicalRevision);
  table.columns[table.columns.indexOf(current)] = column;
  table.schemaRevision = nextRevision(table);
  const instant = nowInstant();
  const writes = new Map<string, number | undefined>();
  for (const row of table.rows) {
    writes.set(row.id, row.cellWrites?.[column.id]);
    const saved = cells.get(row.id);
    if (saved === undefined || deepEqual(row.cells[column.id], saved.after)) continue;
    if (saved.after === undefined) delete row.cells[column.id];
    else row.cells[column.id] = clone(saved.after);
    row.revision = nextRevision(table);
    row.updatedAt = instant;
  }
  const events: DomainEvent[] = [{ type: "field.updated", payload: { column, schemaRevision: table.schemaRevision } }];
  return {
    revisions: { [column.id]: column.revision },
    events,
    next: reverseConversion(tables, logicalRevision, previous, previousRevision, writes, cells),
  };
}

export { commitConversion, conversionFormulaDependencies };
export type { ConvertedCells };
