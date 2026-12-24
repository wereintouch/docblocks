import type { Column, RowWire } from "docblocks-react-ui";
import { ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN, TEXT_TYPES } from "docblocks-react-ui";

import type { SnapshotTable } from "../bridge-snapshot";
import { allocateTableId } from "./bridge-tables";
import type { MemoryBridgeCore } from "./core";
import type { MemoryTable } from "./models";
import { restoreTables } from "./persistence";
import { formatCellDisplay } from "./rows";
import { columnIdAt } from "./schema";

type EnumReference = NonNullable<Column["reference"]>;

function planNewConversionCatalog(core: MemoryBridgeCore, table: MemoryTable, source: Column) {
  const name = `${table.name} ${source.name} enum`;
  const tableId = allocateTableId(core, name);
  const [displayColumnId, colorColumnId] = [columnIdAt(tableId, 1), columnIdAt(tableId, 2)] as const;
  const choices = new Map<string, string>();
  const reference: EnumReference = { kind: "enum", tableId, displayColumnId, colorColumnId, many: false };
  return {
    reference,
    optionId(label: string): string {
      let id = choices.get(label);
      if (id === undefined) {
        id = `r-${tableId}-${choices.size + 1}`;
        choices.set(label, id);
      }
      return id;
    },
    isCurrent: () => !core.tables.has(tableId),
    publish(): void {
      const columns: Column[] = [ENUM_OPTION_NAME_COLUMN, ENUM_OPTION_COLOR_COLUMN].map((name, position) => ({
        id: columnIdAt(tableId, position + 1),
        name,
        position,
        type: "text",
        nullable: true,
        revision: "",
      }));
      const rows = Array.from(choices, ([label, id], index): RowWire => ({
        id,
        orderKey: index + 1,
        revision: "",
        cells: { [displayColumnId]: label },
      }));
      // A new catalog is a baseline of the conversion commit, not a series of client edits.
      const catalog = { id: tableId, name, system: true, columns, rows } satisfies SnapshotTable;
      core.tables.set(tableId, restoreTables({ tables: [catalog] }).get(tableId)!);
    },
  };
}

function catalogOptionLabels(catalog: MemoryTable | undefined, reference: EnumReference): Map<string, string | null> {
  const labels = new Map<string, string | null>();
  if (catalog === undefined) return labels;
  const { columns, rows } = catalog;
  const display =
    columns.find(({ id }) => id === reference.displayColumnId) ??
    columns.find(({ type }) => TEXT_TYPES.has(type.replace(/\[\]$/, "").trim())) ??
    columns[0];
  for (const row of rows) {
    if (row.deletedAt === null)
      labels.set(row.id, display === undefined ? null : formatCellDisplay(row.cells[display.id]));
  }
  return labels;
}

function liveConversionOptionIds(catalog: MemoryTable): Set<string> {
  return new Set(catalog.rows.filter(({ deletedAt }) => deletedAt === null).map(({ id }) => id));
}

export { catalogOptionLabels, liveConversionOptionIds, planNewConversionCatalog };
export type { EnumReference };
