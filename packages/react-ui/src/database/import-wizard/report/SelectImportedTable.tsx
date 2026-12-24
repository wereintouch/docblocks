import { useTranslation } from "react-i18next";

import { useLayoutEffect, useRef, useState } from "react";

import { Alert, AlertDescription, Button } from "../../../shared/ui";
import type { TableRef } from "../../bridge";

interface SelectImportedTableProps {
  table: TableRef;
  onSelect: (table: TableRef) => void | Promise<void>;
}

type SelectionState = "ready" | "pending" | "selected" | "error";

function SelectImportedTable({ table, onSelect }: SelectImportedTableProps) {
  const { t } = useTranslation("databaseImportReport");
  const [state, setState] = useState<SelectionState>("ready");
  const attempt = useRef<symbol | null>(null);

  useLayoutEffect(() => {
    return () => {
      attempt.current = null;
    };
  }, []);

  async function selectTable() {
    if (attempt.current !== null) return;
    const token = Symbol();
    attempt.current = token;
    setState("pending");
    try {
      await onSelect(table);
      if (attempt.current === token) setState("selected");
    } catch {
      if (attempt.current !== token) return;
      attempt.current = null;
      setState("error");
    }
  }

  const selecting = state === "pending";
  const selected = state === "selected";
  return (
    <div className="grid justify-items-start gap-2">
      {state === "error" && (
        <Alert variant="destructive">
          <AlertDescription>{t("selection.error")}</AlertDescription>
        </Alert>
      )}
      <Button
        type="button"
        data-slot="docblocks/database-import-select"
        onClick={selectTable}
        disabled={selecting || selected}
        aria-busy={selecting}
      >
        {selected ? t("selection.selected") : t("selection.select")}
      </Button>
      {selecting && <p role="status">{t("selection.pending")}</p>}
    </div>
  );
}

export { SelectImportedTable };
