import type { Column } from "docblocks-react-ui";

import type { MemoryTable } from "./models";

interface ColumnLineage {
  wireRevision: string;
  logicalRevision: string;
}

const COLUMN_LINEAGE = new WeakMap<MemoryTable, Map<string, ColumnLineage>>();

function columnLogicalRevision(table: MemoryTable, column: Column): string {
  const lineage = COLUMN_LINEAGE.get(table)?.get(column.id);
  // A direct edit issues a revision that is not part of the previous lineage.
  return lineage?.wireRevision === column.revision ? lineage.logicalRevision : column.revision;
}

function rememberColumnLogicalRevision(table: MemoryTable, column: Column, logicalRevision: string): void {
  const lineage = COLUMN_LINEAGE.get(table) ?? new Map<string, ColumnLineage>();
  lineage.set(column.id, { wireRevision: column.revision, logicalRevision });
  COLUMN_LINEAGE.set(table, lineage);
}

function forgetColumnLogicalRevision(table: MemoryTable, columnId: string): void {
  COLUMN_LINEAGE.get(table)?.delete(columnId);
}

/** A soft delete or restore changes the wire revision without editing the column. */
function reissueColumnRevision(table: MemoryTable, column: Column, revision: string): void {
  const logicalRevision = columnLogicalRevision(table, column);
  column.revision = revision;
  rememberColumnLogicalRevision(table, column, logicalRevision);
}

export { forgetColumnLogicalRevision, columnLogicalRevision, reissueColumnRevision, rememberColumnLogicalRevision };
