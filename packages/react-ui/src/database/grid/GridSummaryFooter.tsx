import { useTranslation } from "react-i18next";

import type { SyntheticEvent } from "react";

import type { DatabaseSummary } from "docblocks-core";

import { Button } from "../../shared/ui/Button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "../../shared/ui/DropdownMenu";
import { cn } from "../../shared/ui/cn";
import { type BridgeColumn, summaryOps } from "../bridge";
import { dateTimeCellLabel, parseCellDateTime } from "./cell-datetime";
import { type SummarySession, useSummaryResults } from "./use-summary-results";

interface FooterProps {
  columns: BridgeColumn[];
  frozenCount: number;
  tableId: string;
  session: SummarySession;
  summaries?: DatabaseSummary[];
  onChange?: (patch: { summaries: DatabaseSummary[] }) => void;
}

type Operation = DatabaseSummary["op"];

function displayValue(op: Operation, value: string | number | null, locale: string) {
  if (value === null) return "—";
  if (op === "earliest" || op === "latest") {
    const date = parseCellDateTime(value);
    return date ? dateTimeCellLabel(date, locale) : "—";
  }
  if (typeof value === "string") return value;
  if (op === "percentEmpty" || op === "percentFilled") {
    return (value / 100).toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
  }
  return value.toLocaleString(locale, { maximumSignificantDigits: 17 });
}

function stopGridEvent(event: SyntheticEvent) {
  event.stopPropagation();
}

function SummaryControl({
  column,
  op,
  label,
  onSelect,
}: {
  column: BridgeColumn;
  op?: Operation;
  label: string;
  onSelect: (columnId: string, op?: Operation) => void;
}) {
  const { t } = useTranslation("database");
  const title = t("summary.button", { name: column.name });
  const choices = ["none", ...summaryOps(column)] as const;
  const choose = (choice: (typeof choices)[number]) => () => {
    const next = choice === "none" ? undefined : choice;
    if (next !== op) onSelect(column.id, next);
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          title={label || title}
          aria-label={label ? `${title}: ${label}` : title}
          className="h-full w-full justify-end rounded-none px-2 font-normal"
        >
          <span className="truncate">{label || t("summary.add")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
      >
        {choices.map((choice) => (
          <DropdownMenuCheckboxItem
            key={choice}
            data-summary-op={choice}
            checked={choice === (op ?? "none")}
            onCheckedChange={choose(choice)}
          >
            {t(`summary.${choice}`)}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function GridSummaryFooter({ columns, frozenCount, tableId, session, summaries, onChange }: FooterProps) {
  const { t, i18n } = useTranslation("database");
  const results = useSummaryResults(session, tableId, summaries);
  const settings = new Map(summaries?.map(({ columnId, op }) => [columnId, op]));
  const values = new Map(results?.map((result) => [result.columnId, result]));
  const select = (columnId: string, op?: Operation) => {
    const next = (summaries ?? []).filter((entry) => entry.columnId !== columnId);
    if (op) next.push({ columnId, op });
    onChange?.({ summaries: next });
  };
  const summaryLabel = (columnId: string, op: Operation) => {
    const result = values.get(columnId);
    if (results !== undefined && result?.op !== op) return t("summary.failed");
    const value = result ? displayValue(op, result.value, i18n.language) : "…";
    return t("summary.result", { label: t(`summary.${op}`), value });
  };
  const cells = columns.map((column, index) => {
    const requested = settings.get(column.id);
    const op = requested && summaryOps(column).includes(requested) ? requested : undefined;
    const label = op ? summaryLabel(column.id, op) : "";
    const frozen = index < frozenCount;
    return (
      <div
        key={column.id}
        data-slot="docblocks/database-summary"
        data-column-id={column.id}
        data-summary={op}
        className={cn(
          "flex min-w-0 items-center justify-end bg-card text-xs tabular-nums",
          !op && "text-muted-foreground",
          frozen && "sticky z-10"
        )}
        style={{
          left: frozen ? `var(--grid-left-${index})` : undefined,
          transform: `var(--grid-transform-${index}, none)`,
        }}
      >
        {onChange ? (
          <SummaryControl column={column} op={op} label={label} onSelect={select} />
        ) : (
          <span className="truncate px-2" title={label}>
            {label}
          </span>
        )}
      </div>
    );
  });
  if (!onChange && !columns.some(({ id }) => settings.has(id))) return null;
  return (
    <div
      data-slot="docblocks/database-summaries"
      onKeyDown={stopGridEvent}
      onPaste={stopGridEvent}
      onContextMenu={stopGridEvent}
      className="
        sticky bottom-0 z-12 col-span-full grid grid-cols-subgrid border-t-(length:--docblocks-table-border-width)
        border-(--docblocks-table-border-color) bg-card
      "
    >
      {cells}
    </div>
  );
}

export { GridSummaryFooter };
