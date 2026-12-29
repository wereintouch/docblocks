import { useTranslation } from "react-i18next";

import { useContext } from "react";

import { CheckboxMark } from "../../shared/ui/Checkbox";
import { type BridgeColumn, columnAnnotation } from "../bridge";
import { CellDisplay } from "../grid/cells/CellDisplay";
import { CellError } from "../grid/cells/CellError";
import { RatingDisplay } from "../grid/cells/RatingDisplay";
import { RefValueChips } from "../grid/cells/RefValueChips";
import { RowLinkChips } from "../grid/cells/RowLinkChips";
import { ratingConfig, ratingValue } from "../grid/cells/rating-value";
import { GridMentionContext } from "../grid/mention-context";
import { type RefTableDataMap, refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import { type CardRow, cardValue } from "./card-display";

interface Props {
  row: CardRow;
  column: BridgeColumn;
  refs: RefTableDataMap;
  title?: boolean;
}

function CardValue({ row, column, refs, title }: Props) {
  const { t, i18n } = useTranslation("databaseBoard");
  const mentionProvider = useContext(GridMentionContext);
  if (row.cellErrors?.[column.id]) return <CellError text={t("formulaError")} announce />;
  const value = row.cells[column.id];
  const fallback = title ? t("untitled") : t("empty");
  if (column.type === "rating" && column.system === undefined && column.refKind === undefined) {
    const config = ratingConfig(column.rating);
    const score = ratingValue(value, config.max);
    if (score !== null) return <RatingDisplay value={score} config={config} />;
    return <CellDisplay text={fallback} lines="all" />;
  }
  const text = cardValue(row, column, refs, i18n.language, t, mentionProvider);
  const kind = columnAnnotation(column).valueInput;
  if (kind === "boolean" && !column.system) {
    return (
      <span className="inline-flex items-center px-1">
        <CheckboxMark checked={value === true} />
        <span className="sr-only">{text || t("empty")}</span>
      </span>
    );
  }
  const entry = refEntryOf(column);
  const data = entry && refs[refEntryKey(entry)];
  if (text && data && column.refKind === "row") {
    const fallback = data.denied ? undefined : t("unavailable");
    return <RowLinkChips column={column} data={data} value={value} lines="all" fallback={fallback} />;
  }
  if (text && data && !data.denied) {
    const values = (Array.isArray(value) ? value : [value]).map(String);
    const options = values.map((id) => ({
      value: id,
      label: data.displays[id] || t("unavailable"),
      color: data.colors[id],
    }));
    return <RefValueChips values={values} options={options} lines="all" loading={data.loading} />;
  }
  return (
    <CellDisplay
      text={text || fallback}
      data-system={column.system}
      mono={column.system === "id"}
      alignRight={kind === "number" && !column.system}
      lines="all"
    />
  );
}

export { CardValue };
