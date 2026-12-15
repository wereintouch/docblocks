/** The database table unit's barrel: the external-form data provider (the
 *  `useDatabaseTable` hook over the bridge contract) + the cell-value
 *  equality the no-write guard reads. */
export type { CatalogApproval } from "./column-ops";
export type { RunReversible } from "./reversible-operation";
export { projectedFilter } from "./projected-filter";
export { useDatabaseTable, useDatabaseTableSession } from "./use-database-table";
export type { DatabaseTablePhase, DatabaseTableRow, InverseOp, UseDatabaseTable } from "./models";
export { cellValueEqual, columnToGrid, newMutationContext } from "./utils";
