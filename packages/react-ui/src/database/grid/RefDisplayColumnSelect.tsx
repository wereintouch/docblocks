import { useTranslation } from "react-i18next";

import { Label } from "../../shared/ui/Label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../shared/ui/Select";
import type { Column } from "../bridge";
import { PICKER_SIDE_OFFSET_PX } from "./constants";

const DEFAULT = "default";
const PREFIX = "column:";

function RefDisplayColumnSelect({
  columns,
  value,
  onChange,
}: {
  columns: Column[] | null | undefined;
  value?: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation("database");
  const choices = columns ?? [];
  const select = (next: string) => onChange(next === DEFAULT ? "" : next.slice(PREFIX.length));
  const missing = value && !choices.some((column) => column.id === value);
  return (
    <Label>
      {t("form.displayColumn")}
      <Select value={value ? PREFIX + value : DEFAULT} onValueChange={select} disabled={!columns}>
        <SelectTrigger
          data-slot="docblocks/database-ref-display-column"
          className="w-full justify-start px-2 py-0.5 text-xs shadow-none data-[size=default]:h-7"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start" sideOffset={PICKER_SIDE_OFFSET_PX}>
          <SelectItem value={DEFAULT}>{t("form.displayColumnDefault")}</SelectItem>
          {missing && <SelectItem value={PREFIX + value}>{value}</SelectItem>}
          {choices.map((column) => (
            <SelectItem key={column.id} value={PREFIX + column.id}>
              {column.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {columns === undefined && <span role="status">{t("form.loadingColumns")}</span>}
      {columns === null && <span role="alert">{t("form.columnsFailed")}</span>}
    </Label>
  );
}

export { RefDisplayColumnSelect };
