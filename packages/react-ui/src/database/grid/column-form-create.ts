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
import type { BridgeColumn, DatabaseBridge, EnumOptionInput } from "../bridge";
import { toBridgeError } from "../bridge";
import { newMutationContext } from "../use-database-table";
import { NEW_TABLE_PICK } from "./constants";
import type { AddColumnFormDraft } from "./models";

interface ColumnFormCreateContext {
  bridge: DatabaseBridge;
  tableId: string;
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

function commitColumnFormCreate(ctx: ColumnFormCreateContext, draft: AddColumnFormDraft): void {
  const { bridge, data, readColumnOrder, onViewChange, bumpCatalogRefresh, close, onError } = ctx;
  if (draft.name.trim() === "") return;
  const name = draft.name.trim();

  const commitRef = async (refTableId: string | undefined, enumOptions?: EnumOptionInput[]): Promise<void> => {
    const columnSuffix = String((data.table?.columns.length ?? 0) + 1);
    const column: BridgeColumn = { id: `col${columnSuffix}`, name, type: draft.type };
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
    }
    try {
      const liveColumnId = await data.addColumn(column, enumOptions);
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
        // The system columns stand pinned last: the new column takes the
        // last user seat (before the tail), never the tail's end.
        const systemIds = new Set(
          (data.table?.columns ?? []).flatMap((entry) => (entry.system === undefined ? [] : [entry.id]))
        );
        const nextOrder = [...currentOrder];
        const firstSystem = nextOrder.findIndex((entryId) => systemIds.has(entryId));
        if (firstSystem === -1) nextOrder.push(liveColumnId);
        else nextOrder.splice(firstSystem, 0, liveColumnId);
        onViewChange({ columnOrder: nextOrder });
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
    void commitRef(undefined, enumOptions);
    return;
  }
  if (draft.refKind === undefined) {
    void commitRef(undefined);
    return;
  }
  if (draft.refPick === NEW_TABLE_PICK) {
    const tableName = draft.newTableName.trim();
    if (tableName === "") return;
    void (async () => {
      try {
        const newTableId = (await bridge.createTable({ name: tableName }, newMutationContext())).result.id;
        bumpCatalogRefresh();
        await commitRef(newTableId);
      } catch (error) {
        // The table's create failure: the form stands open with the cause
        // (the commit stands none — the retry is the form's own create
        // press).
        onError(toBridgeError(error).message);
      }
    })();
    return;
  }
  if (draft.refPick === "") return; // the ref stand is required
  void commitRef(draft.refPick);
}

export { commitColumnFormCreate };
export type { ColumnFormCreateContext };
