import { useTranslation } from "react-i18next";

import { Button, Input } from "../../shared/ui";
import { Popover, PopoverContent, PopoverTrigger } from "../../shared/ui/Popover";

type SaveViewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (name: string) => void;
  busy: boolean;
  onSubmit: () => void;
};

function SaveViewDialog({ open, onOpenChange, name, onNameChange, busy, onSubmit }: SaveViewDialogProps) {
  const { t } = useTranslation("databaseViews");
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button data-slot="docblocks/database-view-copy" size="sm" variant="outline" disabled={busy}>
          {t("saveAs")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={t("saveAs")}>
        <form
          data-slot="docblocks/database-view-copy-form"
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <h2 className="font-medium">{t("saveAs")}</h2>
          <label className="flex flex-col gap-1.5 text-sm">
            {t("copyName")}
            <Input size="sm" value={name} disabled={busy} onChange={(event) => onNameChange(event.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button size="sm" type="submit" disabled={busy || !name.trim()}>
              {t("createCopy")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export { SaveViewDialog };
