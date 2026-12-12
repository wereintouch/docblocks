/** The slash Database picker creates, imports, or links a table through the consumer's bridge. */
import { useTranslation } from "react-i18next";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { DatabaseBridge, DatabaseProjection, TableRef } from "../../database";
import { gridSessionKey, newMutationContext, validateProtocolDescriptor } from "../../database";
import { useEditorContext } from "../../editor-provider";
import { Button } from "../../shared/ui/Button";
import { Input } from "../../shared/ui/Input";
import { Check, Plus } from "../../shared/ui/icons";
import { preventDefault, stopPropagation } from "../../shared/utils";
import { ImportPickerAction } from "./ImportPickerAction";

/** The table picker panel (the slash menu's database state). */
function DatabaseSlashPicker({ onCommit, onCancel }: { onCommit: (tableId: string) => void; onCancel: () => void }) {
  const { databaseBridge, databaseProjection, databaseCanImport, viewMode } = useEditorContext();
  const keepSearchFocus = useRef(false);
  if (databaseBridge === undefined || viewMode) return null;
  return (
    <DatabaseSlashPickerPanel
      key={gridSessionKey(databaseBridge, "picker", databaseProjection)}
      bridge={databaseBridge}
      keepSearchFocus={keepSearchFocus}
      projection={databaseProjection}
      canImport={databaseCanImport && databaseProjection === undefined}
      onCommit={onCommit}
      onCancel={onCancel}
    />
  );
}

/** The picker's body: all hooks run unconditionally (the gate lives in the wrapper). */
function DatabaseSlashPickerPanel({
  bridge: databaseBridge,
  keepSearchFocus,
  projection,
  canImport,
  onCommit,
  onCancel,
}: {
  bridge: DatabaseBridge;
  keepSearchFocus: { current: boolean };
  projection?: DatabaseProjection;
  canImport: boolean;
  onCommit: (tableId: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation("slash");
  const [tables, setTables] = useState<TableRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const restoreFocusRef = useRef<(() => void) | null>(null);

  // A created table can remain in the catalog after the picker is dismissed.
  const mountedRef = useRef(true);
  useLayoutEffect(() => {
    mountedRef.current = true;
    const search = searchRef.current;
    if (keepSearchFocus.current) search?.focus();
    return () => {
      keepSearchFocus.current = search !== null && document.activeElement === search;
      mountedRef.current = false;
    };
  }, [keepSearchFocus]);

  useLayoutEffect(() => {
    const search = searchRef.current;
    const focused = document.activeElement;
    if (!canImport || search === null || !(focused instanceof HTMLElement) || search.parentElement?.contains(focused))
      return;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    restoreFocusRef.current = () => {
      if (!focused.isConnected) return;
      focused.focus({ preventScroll: true });
      if (range?.startContainer.isConnected && selection !== null) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    };
    search.focus({ preventScroll: true });
  }, [canImport]);

  // The name input stands focused when the form stands (the keyboard's
  // create flow: the button's click lands the focus, the name types, the
  // Enter / check commits).
  useEffect(() => {
    if (createOpen) nameInputRef.current?.focus();
  }, [createOpen]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // The negotiation stand (the useDatabaseTable bootstrap's
        // contract): the version / the baseline-capability mismatch stands
        // the protocol_mismatch — the list/create stand only over a
        // validated protocol (the silent downgrade is not a stand).
        const descriptor = await databaseBridge.describeProtocol();
        if (cancelled) return;
        validateProtocolDescriptor(descriptor, projection);
        const refs = await databaseBridge.listTables();
        if (!cancelled) setTables(refs);
      } catch (listError) {
        if (!cancelled) setError(listError instanceof Error ? listError.message : String(listError));
      }
    })();
    return () => {
      cancelled = true;
    };
    // The panel key binds its lifetime to the bridge and offer values.
  }, []);

  const create = () => {
    const trimmed = name.trim();
    // The protocol stand: the create stands only over the validated
    // protocol (the mount effect's negotiation — tables === null is the
    // loading / the failed-negotiation stand).
    if (trimmed.length === 0 || creating || tables === null) return;
    setCreating(true);
    setError(null);
    void (async () => {
      try {
        const tableId = (await databaseBridge.createTable({ name: trimmed }, newMutationContext())).result.id;
        if (mountedRef.current) onCommit(tableId);
      } catch (createError) {
        if (mountedRef.current) {
          setCreating(false);
          setError(createError instanceof Error ? createError.message : String(createError));
        }
      }
    })();
  };

  const filtered = (tables ?? []).filter((ref) => ref.name.toLowerCase().includes(query.trim().toLowerCase()));

  const onPickerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onCancel();
    restoreFocusRef.current?.();
  };
  const onPickerBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) onCancel();
  };
  const onNameKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      create();
    }
  };
  const onNameChange = (event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value);
  const openCreate = () => setCreateOpen(true);
  const onQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value);
  const commitRefAt = (ref: TableRef) => () => onCommit(ref.id);

  return (
    <div
      data-slot="docblocks/slash-database-picker"
      className="
        flex w-56 max-w-[calc(100vw-1.5rem)] flex-col gap-2 p-1
        has-[>[data-slot='docblocks/slash-database-import']:not(:empty)]:w-96
      "
      onBlur={onPickerBlur}
      onKeyDown={onPickerKeyDown}
      onKeyUp={stopPropagation}
      onCopy={stopPropagation}
    >
      {createOpen ? (
        <div data-slot="docblocks/slash-database-create-form" className="flex items-center gap-1">
          <Input
            size="sm"
            ref={nameInputRef}
            type="text"
            data-slot="docblocks/slash-database-name"
            className="rounded-sm"
            placeholder={t("database.namePlaceholder")}
            value={name}
            onKeyDown={onNameKeyDown}
            onChange={onNameChange}
          />
          <Button
            data-slot="docblocks/slash-database-create"
            variant="outline"
            size="icon"
            className="size-8 cursor-default rounded-sm bg-transparent disabled:cursor-default dark:bg-transparent"
            disabled={name.trim().length === 0 || creating}
            onMouseDown={preventDefault}
            onClick={create}
          >
            <Check className="size-4" />
          </Button>
        </div>
      ) : (
        <Button
          data-slot="docblocks/slash-database-create-new"
          variant="ghost"
          size="sm"
          className="h-auto cursor-default rounded-sm px-2 py-1.5 text-sm font-normal"
          onMouseDown={preventDefault}
          onClick={openCreate}
        >
          <Plus className="size-4" />
          {t("database.newTable")}
        </Button>
      )}
      {error !== null && (
        <div data-slot="docblocks/slash-database-error" className="px-2 py-1 text-xs text-destructive">
          {error}
        </div>
      )}
      <Input
        ref={searchRef}
        size="sm"
        type="text"
        data-slot="docblocks/slash-database-search"
        className="rounded-sm"
        aria-label={t("database.searchPlaceholder")}
        placeholder={t("database.searchPlaceholder")}
        value={query}
        onChange={onQueryChange}
      />
      {canImport && <ImportPickerAction bridge={databaseBridge} onCommit={onCommit} />}
      {tables === null ? (
        <div data-slot="docblocks/slash-database-loading" className="px-2 py-1 text-sm text-muted-foreground">
          {t("database.loading")}
        </div>
      ) : (
        <div data-slot="docblocks/slash-database-list" className="max-h-40 overflow-y-auto">
          {filtered.length === 0 && (
            <div data-slot="docblocks/slash-database-empty" className="px-2 py-1 text-sm text-muted-foreground">
              {query.trim().length > 0 ? t("database.noMatch") : t("database.empty")}
            </div>
          )}
          {filtered.map((ref) => (
            <Button
              key={ref.id}
              data-slot="docblocks/slash-database-table"
              data-table-id={ref.id}
              variant="ghost"
              size="sm"
              role="menuitem"
              className="h-auto w-full cursor-default justify-start rounded-sm px-2 py-1.5 text-sm font-normal"
              // The mousedown suppression keeps the caret's selection alive
              // across the click (the menu panel idiom).
              onMouseDown={preventDefault}
              onClick={commitRefAt(ref)}
            >
              {ref.name}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export { DatabaseSlashPicker };
