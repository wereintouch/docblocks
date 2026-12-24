import { useTranslation } from "react-i18next";

import { useLayoutEffect, useRef } from "react";

import { Button } from "../../shared/ui";

type SwitchViewDialogProps = {
  busy: boolean;
  canSave: boolean;
  saveDisabled: boolean;
  error: string | null | undefined;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
};

function SwitchViewDialog({ busy, canSave, saveDisabled, error, onSave, onDiscard, onStay }: SwitchViewDialogProps) {
  const { t } = useTranslation("databaseViews");
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    return () => dialog.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      data-slot="docblocks/database-view-switch"
      aria-label={t("switchPrompt")}
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onStay();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (!busy) onStay();
      }}
      className="
        fixed inset-0 m-auto max-w-[calc(100%-2rem)] rounded-lg border border-border bg-popover p-5
        text-popover-foreground shadow-lg
        backdrop:bg-black/40
      "
    >
      <h2 className="font-medium">{t("switchPrompt")}</h2>
      {error && <p role="alert">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={onStay}>
          {t("stay")}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onDiscard}>
          {t("discardSwitch")}
        </Button>
        {canSave && (
          <Button size="sm" disabled={busy || saveDisabled} onClick={onSave}>
            {t("saveSwitch")}
          </Button>
        )}
      </div>
    </dialog>
  );
}

export { SwitchViewDialog };
