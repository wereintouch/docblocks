import { useTranslation } from "react-i18next";

import { type RefObject, useState } from "react";

import { getDatabaseExtension } from "../../bridge";
import type { BridgeColumn, ConversionsExtension } from "../../bridge";
import type { useDatabaseTableSession } from "../../use-database-table";
import { GridErrorNote } from "../GridErrorNote";
import type { GridBodyProps } from "../models";
import type { useFormulaFilters } from "../use-formula-filters";
import { ConversionDialog } from "./ConversionDialog";
import { conversionSource } from "./conversion-targets";
import { useConversionIssue } from "./use-conversion-issue";

interface GridConversionOptions extends Pick<GridBodyProps, "tableId" | "readView"> {
  session: ReturnType<typeof useDatabaseTableSession>;
  tableRef: RefObject<HTMLDivElement | null>;
  selectCell: (rowId: string, columnId: string) => void;
  beginTypeChange: ReturnType<typeof useFormulaFilters>;
}

interface ConversionDraft {
  column: BridgeColumn;
  extension: ConversionsExtension;
}

/** A conversion belongs to one grid and column, independent of the header menu lifetime. */
function useGridConversion({
  tableId,
  session,
  tableRef,
  selectCell,
  beginTypeChange,
  readView,
}: GridConversionOptions) {
  const { t } = useTranslation("database");
  const { bridge, data, reversible } = session;
  const { run } = reversible;
  const conversions =
    run && data.phase === "ready"
      ? getDatabaseExtension(bridge.extensions, new Set(data.capabilities), "conversions")
      : undefined;
  const [draft, setDraft] = useState<ConversionDraft>();
  const issue = useConversionIssue({ data, tableRef, selectCell });
  // A feed event can announce the converted type before the operation status is known.
  // Retain the submitting dialog so a native modal never blocks access to recovery.
  const column = reversible.busy ? draft?.column : data.table?.columns.find(({ id }) => draft?.column.id === id);
  if (draft && (draft.extension !== conversions || !column || !conversionSource(column))) setDraft(undefined);
  const openFor = (target: BridgeColumn) => {
    if (!conversions || !conversionSource(target) || reversible.busy) return;
    return () => setDraft({ column: target, extension: conversions });
  };
  const close = () => setDraft((current) => (current === draft ? undefined : current));
  const apply = async (previewId: string) => {
    if (!column || !run || !conversions || !readView()) return close();
    const id = column.id;
    await run(
      "applyConversion",
      (ctx) => conversions.applyConversion(tableId, id, { previewId }, ctx),
      beginTypeChange(id)
    );
    close();
  };
  const goTo = (rowId: string) => {
    close();
    if (column) issue.goTo(rowId, column.id);
  };
  const dialog =
    column && conversions && draft?.extension === conversions ? (
      <ConversionDialog
        tableId={tableId}
        column={column}
        conversions={conversions}
        onApply={apply}
        onClose={close}
        onIssue={goTo}
        checkStatus={reversible.checkStatus}
      />
    ) : (
      <GridErrorNote error={issue.unavailable ? t("conversion.outsideView") : null} />
    );
  return { openFor, dialog };
}

export { useGridConversion };
