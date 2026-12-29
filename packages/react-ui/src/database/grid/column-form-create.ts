/**
 * The column form's create commit (the button's press only): the name over
 * the input, the type-specific block over the draft. An enum's catalog
 * (the hidden dictionary, and the junction where the consumer keeps one)
 * is the consumer's structure: the create stands ONE `createColumn` whose
 * `enumOptions` the consumer turns into the catalog — the client neither
 * creates nor names it. The row-link's new table stands the consumer's
 * visible table (the user's explicit pick). The failures stand the form
 * open (the retry is the form's own create press) with the cause over the
 * form's error line; the catalog re-reads over the partial's stand.
 */
import type { DatabaseRating } from "docblocks-core";

import type { BridgeColumn, ColumnSystem, DatabaseBridge, EnumOptionInput } from "../bridge";
import { toBridgeError } from "../bridge";
import { newMutationContext } from "../use-database-table";
import { NEW_TABLE_PICK } from "./constants";
import type { AddColumnFormDraft } from "./models";
import { systemColumnSpec } from "./system-columns";

interface ColumnFormCreateContext {
  bridge: DatabaseBridge;
  isCurrent: () => boolean;
  data: {
    table: { columns: readonly BridgeColumn[] } | null;
    addColumn(column: BridgeColumn, enumOptions?: EnumOptionInput[]): Promise<string>;
  };
  readColumnOrder: () => string[] | undefined;
  onViewChange: (patch: Record<string, unknown>) => void;
  bumpCatalogRefresh: () => void;
  /** The form's close (the commit's success stand). */
  close: () => void;
  /** The commit's failure message (the form's error line). */
  onError: (message: string) => void;
}

/** The add-column menu's system entry's context (the show's commit — no
 *  form stands over it). */
interface SystemColumnShowContext {
  data: { addColumn(column: BridgeColumn): Promise<string> };
  readColumnOrder: () => string[] | undefined;
  onViewChange: (patch: Record<string, unknown>) => void;
}

/** Shows a system role: the create carrying the `system` role adds the
 *  consumer's wire column (the role's show / hide is the table state's
 *  stand, not a column definition), and the explicit order appends the
 *  bridge-assigned id. The failure stands the hook's error note (the grid
 *  shows it); there is no form to keep open. */
async function commitSystemColumnShow(ctx: SystemColumnShowContext, role: ColumnSystem): Promise<void> {
  const liveColumnId = await ctx.data.addColumn(systemColumnSpec(role));
  const currentOrder = ctx.readColumnOrder();
  if (currentOrder !== undefined) ctx.onViewChange({ columnOrder: [...currentOrder, liveColumnId] });
}

async function commitColumnFormCreate(
  ctx: ColumnFormCreateContext,
  draft: AddColumnFormDraft,
  rating?: DatabaseRating
): Promise<void> {
  const { bridge, data, readColumnOrder, onViewChange, bumpCatalogRefresh, close, onError, isCurrent } = ctx;
  if (draft.name.trim() === "") return;
  const name = draft.name.trim();

  const commitRef = async (refTableId: string | undefined, enumOptions?: EnumOptionInput[]): Promise<void> => {
    if (!isCurrent()) return;
    const columnSuffix = String((data.table?.columns.length ?? 0) + 1);
    const column: BridgeColumn = { id: `col${columnSuffix}`, name, type: draft.type };
    if (rating !== undefined) column.rating = rating;
    if (draft.numberKind !== undefined) {
      column.thousands = draft.thousands;
      if (draft.prefix !== "") column.prefix = draft.prefix;
      if (draft.suffix !== "") column.suffix = draft.suffix;
      column.allowNegative = draft.allowNegative;
      if (draft.numberKind === "decimal") column.decimals = draft.decimals;
    }
    if (draft.refKind !== undefined) {
      column.refKind = draft.refKind;
      if (draft.refMany) column.refMany = true;
      if (refTableId !== undefined) column.refTableId = refTableId;
      if (draft.refKind === "row" && draft.refDisplayColumn !== undefined)
        column.refDisplayColumn = draft.refDisplayColumn;
    }
    try {
      const liveColumnId = await data.addColumn(column, enumOptions);
      if (!isCurrent()) return;
      // The create commit keeps the view's column order complete: the
      // block's explicit `columnOrder` (a previous drag committed it)
      // stands the visible order, so the new column is appended to its
      // end over the bridge-assigned id (the draft's placeholder stands
      // the form's local only) — one `updateBlock` (the view attr, CRDT /
      // undo as the current ones). Read fresh over the stand: the enum's
      // commit runs in the async's tail, where the render-time
      // `columnOrder` prop stands stale. Without an explicit order the
      // bridge's schema order stands (the create appends to the end) and
      // the attr is left untouched.
      const currentOrder = readColumnOrder();
      if (currentOrder !== undefined) {
        onViewChange({ columnOrder: [...currentOrder, liveColumnId] });
      }
    } catch (error) {
      // The create's failure: the form stands open with the cause (the
      // retry is the form's own create press); the hook's operation
      // failure stands the hook's transient display.
      onError(toBridgeError(error).message);
      return;
    }
    close();
  };

  if (draft.refKind === "enum") {
    // The enum's options' draft over the consumer's catalog create: the
    // empty names drop (the form's own stand), the color's absent stand is
    // the neutral chip.
    const enumOptions = (draft.enumOptions ?? []).flatMap((option) =>
      option.name.trim() === ""
        ? []
        : [{ name: option.name.trim(), ...(option.color !== null ? { color: option.color } : {}) }]
    );
    return commitRef(undefined, enumOptions);
  }
  if (draft.refKind === undefined) return commitRef(undefined);
  if (draft.refPick === NEW_TABLE_PICK) {
    const tableName = draft.newTableName.trim();
    if (tableName === "") return;
    try {
      const newTableId = (await bridge.createTable({ name: tableName }, newMutationContext())).result.id;
      bumpCatalogRefresh();
      await commitRef(newTableId);
    } catch (error) {
      onError(toBridgeError(error).message);
    }
    return;
  }
  if (draft.refPick === "") return; // the ref stand is required
  return commitRef(draft.refPick);
}

export { commitColumnFormCreate, commitSystemColumnShow };
export type { ColumnFormCreateContext, SystemColumnShowContext };
