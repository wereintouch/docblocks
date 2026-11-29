/**
 * The in-memory bridge's enum catalog create (the consumer's structure):
 * the hidden dictionary over the `name` / `color` columns + the option
 * rows — the atomic stand of the column create's `enumOptions`.
 */
import type { EnumOptionInput, MutationContext } from "docblocks-react-ui";
import { ENUM_OPTION_COLOR_COLUMN, ENUM_OPTION_NAME_COLUMN } from "docblocks-react-ui";

import { batchRows } from "./bridge-rows";
import { createColumn } from "./bridge-schema";
import { createTable } from "./bridge-tables";
import type { MemoryBridgeCore } from "./core";
import type { MemoryTable } from "./models";

/** The created catalog's ids (the reference's fields). */
interface EnumCatalogIds {
  tableId: string;
  displayColumnId: string;
  colorColumnId: string;
}

/** The enum catalog's create (the consumer's structure — the reference
 *  implementation's stand): the hidden dictionary over the `name` /
 *  `color` columns + the option rows. The operation stands its own derived
 *  ids under the outer create's `operationId` (a retry of the outer op
 *  replays the catalog's idempotent ops — no duplicate dictionary). */
async function createEnumCatalog(
  core: MemoryBridgeCore,
  table: MemoryTable,
  columnName: string,
  options: EnumOptionInput[],
  ctx: MutationContext
): Promise<EnumCatalogIds> {
  const inner = (suffix: string): MutationContext => ({
    operationId: `${ctx.operationId}:enum-catalog:${suffix}`,
    issuedAt: ctx.issuedAt,
  });
  const dictionary = await createTable(
    core,
    { name: `${table.name} ${columnName} enum`, system: true },
    inner("table")
  );
  const dictionaryId = dictionary.result.id;
  const nameColumn = await createColumn(
    core,
    dictionaryId,
    { column: { name: ENUM_OPTION_NAME_COLUMN, type: "text", position: 0, nullable: true } },
    inner("name")
  );
  const colorColumn = await createColumn(
    core,
    dictionaryId,
    { column: { name: ENUM_OPTION_COLOR_COLUMN, type: "text", position: 1, nullable: true } },
    inner("color")
  );
  const ops = options.flatMap((option) => {
    const label = typeof option.name === "string" ? option.name.trim() : "";
    if (label === "") return [];
    const cells: Record<string, unknown> = { [nameColumn.result.id]: label };
    if (typeof option.color === "string" && option.color !== "") cells[colorColumn.result.id] = option.color;
    return [{ op: "create" as const, row: cells, beforeRowId: null }];
  });
  if (ops.length > 0) await batchRows(core, dictionaryId, { ops }, inner("options"));
  return {
    tableId: dictionaryId,
    displayColumnId: nameColumn.result.id,
    colorColumnId: colorColumn.result.id,
  };
}

export { createEnumCatalog };
export type { EnumCatalogIds };
