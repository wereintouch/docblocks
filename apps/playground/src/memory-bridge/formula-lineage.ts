import type { Column } from "docblocks-react-ui";

import type { MemoryTable } from "./models";

interface FormulaLineage {
  wireRevision: string;
  logicalRevision: string;
}

const FORMULA_LINEAGE = new WeakMap<MemoryTable, Map<string, FormulaLineage>>();

function formulaLogicalRevision(table: MemoryTable, column: Column): string {
  const lineage = FORMULA_LINEAGE.get(table)?.get(column.id);
  // A direct edit issues a revision that is not part of the previous lineage.
  return lineage?.wireRevision === column.revision ? lineage.logicalRevision : column.revision;
}

function rememberFormulaLogicalRevision(table: MemoryTable, column: Column, logicalRevision: string): void {
  const lineage = FORMULA_LINEAGE.get(table) ?? new Map<string, FormulaLineage>();
  lineage.set(column.id, { wireRevision: column.revision, logicalRevision });
  FORMULA_LINEAGE.set(table, lineage);
}

function forgetFormulaLogicalRevision(table: MemoryTable, columnId: string): void {
  FORMULA_LINEAGE.get(table)?.delete(columnId);
}

/** A soft delete or restore changes the wire revision without editing the formula. */
function reissueColumnRevision(table: MemoryTable, column: Column, revision: string): void {
  const logicalRevision = formulaLogicalRevision(table, column);
  column.revision = revision;
  if (column.formula !== undefined) rememberFormulaLogicalRevision(table, column, logicalRevision);
}

export { forgetFormulaLogicalRevision, formulaLogicalRevision, reissueColumnRevision, rememberFormulaLogicalRevision };
