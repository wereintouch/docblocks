import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui/Button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../shared/ui/Select";

interface Props {
  commonName?: string;
  local: boolean;
  locked?: boolean;
  error?: string;
  reload: () => void;
  onChange: (patch: Record<string, unknown>) => void;
}

function BlockViewBar({ commonName, local, locked, error, reload, onChange }: Props) {
  const { t } = useTranslation("databaseViews");
  const source = local ? "block" : "common";
  function select(value: string) {
    if (!locked && value !== source && (value === "block" || value === "common")) onChange({ viewSource: value });
  }
  if (commonName === undefined && !local && error === undefined) return <span role="status">{t("loading")}</span>;
  return (
    <div data-slot="docblocks/database-view-bar" className="flex flex-wrap items-center gap-1">
      {!locked && (
        <Select value={source} onValueChange={select}>
          <SelectTrigger data-slot="docblocks/database-view-select" aria-label={t("view")} size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value="common">{commonName || t("common")}</SelectItem>
            <SelectItem value="block">{t("block")}</SelectItem>
          </SelectContent>
        </Select>
      )}
      {!local && error !== undefined && (
        <span role="alert">
          {error || t("failed")}{" "}
          <Button size="sm" variant="outline" onClick={reload}>
            {t("reload")}
          </Button>
        </span>
      )}
    </div>
  );
}
export { BlockViewBar };
