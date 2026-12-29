import { useTranslation } from "react-i18next";

import { useCallback, useEffect, useRef, useState } from "react";

import { DEFAULT_DATABASE_RATING, MAX_DATABASE_RATING } from "docblocks-core";

import type { BridgeColumn, ColumnSystem, DatabaseBridge } from "../bridge";
import { useDatabaseTable } from "../use-database-table";
import { commitColumnFormCreate, commitSystemColumnShow } from "./column-form-create";
import {
  MIN_RATING_MAX,
  emptyColumnForm,
  parseRatingMax,
  parseRatingSettings,
  ratingSettingsDraft,
} from "./column-form-draft";
import { commitColumnFormEdit } from "./column-form-edit";
import { REF_NONE_PICK } from "./constants";
import type { AddColumnFormDraft, AddColumnTypeEntry, EnumOptionDraft, RatingSettingsDraft } from "./models";
import { useBridgeTables } from "./use-bridge-tables";
import { useDisplayColumns } from "./use-display-columns";
import type { RefTableDataMap } from "./use-ref-tables";
import { refEntryKey, refEntryOf } from "./use-ref-tables";

interface UseColumnFormContext {
  bridge: DatabaseBridge;
  tableId: string;
  data: ReturnType<typeof useDatabaseTable>;
  refTableData: RefTableDataMap;
  readColumnOrder: () => string[] | undefined;
  onViewChange: (patch: Record<string, unknown>) => void;
}

function useColumnForm({ bridge, tableId, data, refTableData, readColumnOrder, onViewChange }: UseColumnFormContext) {
  const { t } = useTranslation("database");
  const [addingColumn, setAddingColumn] = useState(false);
  const [columnFormOpen, setColumnFormOpen] = useState(false);
  const [columnForm, setColumnForm] = useState<AddColumnFormDraft | null>(null);
  // The commit's failure (the form stands open with the cause over its
  // error line; a fresh open / the next commit clears it).
  const [columnFormError, setColumnFormError] = useState<string | null>(null);
  // The form's type-specific block stand (the catalog's flag — the number's
  // display attributes / the ref table's pick over the name).
  const columnFormNumber = columnForm?.numberKind !== undefined;
  const columnFormRef = columnForm?.refKind !== undefined;
  // The table catalog (the ref form's pick list; the new-table creation
  // stands the fresh catalog over the refresh bump).
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const identityRef = useRef({ bridge, tableId });
  if (identityRef.current.bridge !== bridge || identityRef.current.tableId !== tableId) {
    identityRef.current = { bridge, tableId };
  }
  const identity = identityRef.current;
  const saveRef = useRef<{ identity: typeof identity; epoch: number } | null>(null);
  const formEpochRef = useRef(0);
  const saving = () => saveRef.current?.identity === identity && saveRef.current.epoch === formEpochRef.current;
  const ready = data.phase === "ready" && data.table !== null;
  const bridgeTables = useBridgeTables(bridge, catalogRefresh, ready);
  const displayColumns = useDisplayColumns(
    bridge,
    columnForm?.refPick ?? "",
    columnFormOpen && columnForm?.refKind === "row"
  );
  const bumpCatalogRefresh = useCallback(() => setCatalogRefresh((key) => key + 1), []);

  const editableCatalog = (column: BridgeColumn) => {
    const entry = refEntryOf(column);
    if (entry === undefined) return;
    const ref = refTableData[refEntryKey(entry)];
    if (ref === undefined || ref.loading || ref.approval?.aborted) return;
    return ref;
  };

  const close = useCallback(() => {
    formEpochRef.current += 1;
    setColumnFormOpen(false);
    setColumnForm(null);
    setColumnFormError(null);
  }, []);

  useEffect(() => close(), [identity, close]);

  // Retain the issued ID even if the option was removed while saving. The
  // next save then deletes that row instead of leaving it in the catalog.
  const bindCreatedEnumOption = (uid: string, rowId: string) => {
    setColumnForm((draft) =>
      draft === null
        ? draft
        : {
            ...draft,
            enumOptions: draft.enumOptions?.map((option) => (option.uid === uid ? { ...option, rowId } : option)),
            enumSeenRowIds: [...(draft.enumSeenRowIds ?? []), rowId],
          }
    );
  };

  const commitColumnForm = () => {
    const draft = columnForm;
    if (!ready || draft === null || draft.name.trim() === "" || saving()) return;
    const rating = draft.rating === undefined ? undefined : parseRatingSettings(draft.rating);
    if (draft.rating !== undefined && rating === undefined) {
      const message =
        parseRatingMax(draft.rating.max) === undefined
          ? t("form.rating.invalidMax", { min: MIN_RATING_MAX, max: MAX_DATABASE_RATING })
          : t("form.rating.invalidSettings");
      setColumnFormError(message);
      return;
    }
    let refApproval: AbortSignal | undefined;
    if (draft.editColumnId !== undefined) {
      const column = data.table?.columns.find((item) => item.id === draft.editColumnId);
      if (
        column === undefined ||
        (rating !== undefined ? column.type !== "rating" : column.refTableId !== draft.refPick) ||
        column.refKind !== draft.refKind ||
        (column.refMany === true) !== (draft.refMany === true)
      )
        return;
      if (column.refKind === "enum") {
        const ref = editableCatalog(column);
        if (ref === undefined) return;
        refApproval = ref.approval;
      }
    }
    setColumnFormError(null);
    const save = { identity, epoch: formEpochRef.current };
    saveRef.current = save;
    const isCurrent = () => identityRef.current === identity && formEpochRef.current === save.epoch;
    const session = {
      bridge,
      data,
      isCurrent,
      bumpCatalogRefresh: () => {
        if (isCurrent()) bumpCatalogRefresh();
      },
      close: () => {
        if (isCurrent()) close();
      },
      onError: (message: string) => {
        if (isCurrent()) setColumnFormError(message);
      },
    };
    const commit =
      draft.editColumnId !== undefined
        ? commitColumnFormEdit(
            {
              ...session,
              refApproval,
              onCreatedOption: (uid, rowId) => {
                if (isCurrent()) bindCreatedEnumOption(uid, rowId);
              },
            },
            draft,
            rating
          )
        : commitColumnFormCreate({ ...session, readColumnOrder, onViewChange }, draft, rating);
    void commit.finally(() => {
      if (saveRef.current === save) saveRef.current = null;
    });
  };

  const openForm = (draft: AddColumnFormDraft) => {
    formEpochRef.current += 1;
    setColumnForm(draft);
    setColumnFormError(null);
    setColumnFormOpen(true);
  };
  const openCreateForm = (entry: AddColumnTypeEntry) => {
    setAddingColumn(false);
    openForm(emptyColumnForm(entry, t(entry.labelKey)));
  };

  const openColumnFormEdit = (column: BridgeColumn) => {
    const draft = emptyColumnForm(
      { key: column.id, type: column.type, labelKey: "", refKind: column.refKind, refMany: column.refMany },
      column.name
    );
    if (column.type === "rating" && column.refKind === undefined) {
      const settings = { ...(column.rating ?? DEFAULT_DATABASE_RATING) };
      openForm({
        ...draft,
        rating: ratingSettingsDraft(settings),
        ratingAtOpen: { name: column.name, settings },
        editColumnId: column.id,
      });
      return;
    }
    if (column.refTableId === undefined) return;
    if (column.refKind === "row") {
      openForm({
        ...draft,
        refPick: column.refTableId,
        refDisplayColumn: column.refDisplayColumn,
        editColumnId: column.id,
      });
      return;
    }
    if (column.refKind !== "enum") return;
    const refData = editableCatalog(column);
    if (refData === undefined) return;
    const options = refData.rowIds.map((rowId) => ({
      rowId,
      name: refData.displays[rowId] ?? rowId,
      color: refData.colors[rowId] ?? null,
    }));
    openForm({
      ...draft,
      type: "enum",
      refPick: column.refTableId,
      enumOptions: options,
      // Only options visible when the form opened can be removed by this save.
      enumSeenRowIds: options.map((option) => option.rowId),
      editColumnId: column.id,
    });
  };

  /** The add-column menu's system entry (the role the schema does not
   *  carry): the show commits at once — no create form stands over it;
   *  the failure stands the hook's error note. */
  const showSystemColumn = (role: ColumnSystem) => {
    setAddingColumn(false);
    void commitSystemColumnShow({ data, readColumnOrder, onViewChange }, role).catch(() => undefined);
  };

  /** The form's open's stand: the close (the outside press / the Escape)
   *  drops the draft — the next open stands a fresh one. */
  const onColumnFormOpenChange = (open: boolean) => {
    if (open) setColumnFormOpen(true);
    // Keep the draft and its receipts together while a multi-stage save runs.
    else if (!saving()) close();
  };

  /** The form's field updaters (each patches its own key; the draft's
   *  absence is a no-op — the form's open stand sets it). */
  const patchColumnForm = (patch: Partial<AddColumnFormDraft>) => {
    setColumnForm((draft) => (draft === null ? draft : { ...draft, ...patch }));
  };
  const onColumnNameChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    patchColumnForm({ name: event.target.value });
  const onColumnRatingChange = (rating: RatingSettingsDraft) => patchColumnForm({ rating });
  const onColumnDecimalsChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    patchColumnForm({ decimals: Number(event.target.value) || 0 });
  const onColumnThousandsChange = (checked: boolean | "indeterminate") =>
    patchColumnForm({ thousands: checked === true });
  const onColumnPrefixChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    patchColumnForm({ prefix: event.target.value });
  const onColumnSuffixChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    patchColumnForm({ suffix: event.target.value });
  const onColumnAllowNegativeChange = (checked: boolean | "indeterminate") =>
    patchColumnForm({ allowNegative: checked === true });
  const onColumnEnumOptionsChange = (next: EnumOptionDraft[]) =>
    patchColumnForm({
      enumOptions: next.map((option) =>
        option.rowId === undefined && option.uid === undefined ? { ...option, uid: crypto.randomUUID() } : option
      ),
    });
  const onColumnRefPickChange = (next: string) =>
    patchColumnForm({ refPick: next === REF_NONE_PICK ? "" : next, newTableName: "", refDisplayColumn: undefined });
  const onColumnDisplayChange = (next: string) => patchColumnForm({ refDisplayColumn: next || undefined });
  const onColumnNewTableNameChange = (event: React.ChangeEvent<HTMLInputElement>) =>
    patchColumnForm({ newTableName: event.target.value });

  return {
    addingColumn,
    setAddingColumn,
    columnFormOpen,
    columnForm,
    columnFormError,
    columnFormNumber,
    columnFormRef,
    bridgeTables,
    displayColumns,
    onColumnDisplayChange,
    commitColumnForm,
    openCreateForm,
    openColumnFormEdit,
    showSystemColumn,
    onColumnFormOpenChange,
    onColumnNameChange,
    onColumnRatingChange,
    onColumnDecimalsChange,
    onColumnThousandsChange,
    onColumnPrefixChange,
    onColumnSuffixChange,
    onColumnAllowNegativeChange,
    onColumnEnumOptionsChange,
    onColumnRefPickChange,
    onColumnNewTableNameChange,
  };
}

export { useColumnForm };
export type { UseColumnFormContext };
