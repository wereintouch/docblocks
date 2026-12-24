import { useTranslation } from "react-i18next";

import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { stopPropagation } from "../../shared/utils";
import { FormulaEditor } from "./FormulaEditor";
import type { FormulaEditorProps } from "./use-formula-editor";

type Editor = Omit<FormulaEditorProps, "onClose" | "initialColumnId">;
const GridFormulaContext = createContext<((columnId: string) => void) | undefined>(undefined);

function GridFormulaProvider({ children, editor }: { children: ReactNode; editor?: Editor }) {
  return editor ? <FormulaMenus editor={editor}>{children}</FormulaMenus> : children;
}

// The menu item is removed on selection. Keep the dialog independent of the dropdown's focus and anchor.
function FormulaMenus({ children, editor }: { children: ReactNode; editor: Editor }) {
  const { t } = useTranslation("database");
  const [columnId, setColumnId] = useState<string>();
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => setColumnId(undefined);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    dialog.querySelector<HTMLElement>("input, textarea")?.focus();
    return () => dialog.close?.();
  }, [columnId]);
  return (
    <GridFormulaContext.Provider value={setColumnId}>
      {children}
      {columnId !== undefined && (
        <dialog
          ref={ref}
          aria-label={t(columnId ? "formula.title" : "formula.newTitle")}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onKeyDown={stopPropagation}
          className="
            fixed inset-0 m-auto max-h-[90dvh] w-xl max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg border
            border-border bg-popover p-5 text-popover-foreground shadow-lg
            backdrop:bg-black/40
          "
        >
          <FormulaEditor {...editor} initialColumnId={columnId} onClose={close} />
        </dialog>
      )}
    </GridFormulaContext.Provider>
  );
}

function useGridFormula() {
  return useContext(GridFormulaContext);
}

export { GridFormulaProvider, useGridFormula };
