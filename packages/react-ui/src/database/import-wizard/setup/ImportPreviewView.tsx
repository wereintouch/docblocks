import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import type { ImportLocation, ImportPreview, ImportPreviewRange, ImportSampleValue, ImportSheet } from "../../bridge";

function formatLocation(t: TFunction<"databaseImportSetup">, location: ImportLocation, sheet: ImportSheet | null) {
  if (location.kind === "json") {
    const index = t("jsonIndex", { index: location.index });
    return location.key === undefined ? index : t("sourceKey", { location: index, key: location.key });
  }
  const row =
    location.sheet === null
      ? t("row", { row: location.row })
      : t("sheetRow", { row: location.row, sheet: sheet?.id === location.sheet ? sheet.name : location.sheet });
  return location.field === undefined ? row : t("sourceField", { location: row, field: location.field });
}

function VerifiedRange({ range, sheet }: { range: ImportPreviewRange; sheet: ImportSheet | null }) {
  const { t } = useTranslation("databaseImportSetup");
  const lines = [];
  if (sheet) lines.push(sheet.name);
  if (range.kind === "json") {
    lines.push(
      range.lastIndex === null ? t("noData") : t("jsonRange", { first: range.firstIndex, last: range.lastIndex })
    );
  } else {
    const { header, firstColumn, lastColumn, lastDataRow } = range;
    const firstDataRow = header.kind === "header" ? header.lastRow + 1 : header.firstDataRow;
    lines.push(t("gridColumns", { first: firstColumn, last: lastColumn }));
    lines.push(
      header.kind === "header" ? t("gridHeader", { first: header.firstRow, last: header.lastRow }) : t("noHeader")
    );
    lines.push(lastDataRow === null ? t("noData") : t("gridData", { first: firstDataRow, last: lastDataRow }));
  }
  return (
    <div data-slot="docblocks/database-import-range" className="rounded-md border border-border bg-muted/30 p-3">
      <p className="font-medium">{t("verifiedRange")}</p>
      <ul className="flex flex-wrap gap-x-4 text-muted-foreground">
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

function PreviewTotals({ totals }: { totals: ImportPreview["totals"] }) {
  const { t, i18n } = useTranslation("databaseImportSetup");
  const format = new Intl.NumberFormat(i18n.resolvedLanguage);
  const rows = ["dataRows", "createdRows", "skippedRows", "skippedCells"] as const;
  return (
    <div>
      <p className="font-medium">{t("totals")}</p>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {rows.map((row) => (
          <div className="rounded-md bg-muted p-2" key={row}>
            <dt className="text-muted-foreground">{t(row)}</dt>
            <dd className="font-medium tabular-nums">{format.format(totals[row])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SampleCell({ value }: { value: ImportSampleValue | undefined }) {
  const { t } = useTranslation("databaseImportSetup");
  const emptyLabel = value === undefined ? t("missing") : value === null ? t("null") : null;
  const text = emptyLabel === null ? (typeof value === "string" ? value : JSON.stringify(value)) : null;
  return (
    <td className="border border-border px-2 py-1 align-top">
      {emptyLabel === null ? (
        <span className="wrap-anywhere whitespace-pre-wrap">{text}</span>
      ) : (
        <i className="text-muted-foreground">{emptyLabel}</i>
      )}
    </td>
  );
}

function PreviewSample({ columns, sample, sheet }: Pick<ImportPreview, "columns" | "sample" | "sheet">) {
  const { t } = useTranslation("databaseImportSetup");
  const visible = columns.filter((column) => !column.skip);
  if (sample.length === 0) return null;
  return (
    <div className="max-h-64 min-w-0 overflow-auto rounded-md border border-border">
      <table className="w-full min-w-max border-collapse text-start">
        <caption className="p-2 text-start font-medium">{t("sample")}</caption>
        <thead className="bg-muted">
          <tr>
            <th scope="col" className="border border-border px-2 py-1 text-start">
              {t("location")}
            </th>
            {visible.map((column) => (
              <th scope="col" className="border border-border px-2 py-1 text-start" key={column.sourceKey}>
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sample.map(({ location, cells }) => (
            <tr key={JSON.stringify(location)}>
              <th scope="row" className="border border-border px-2 py-1 text-start align-top font-medium">
                {formatLocation(t, location, sheet)}
              </th>
              {visible.map(({ sourceKey }) => (
                <SampleCell key={sourceKey} value={Object.hasOwn(cells, sourceKey) ? cells[sourceKey] : undefined} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewIssues({ issues, sheet }: Pick<ImportPreview, "issues" | "sheet">) {
  const { t } = useTranslation("databaseImportSetup");
  if (!issues.length) return null;
  return (
    <div>
      <p className="font-medium">{t("issues")}</p>
      <ul className="max-h-40 list-disc overflow-auto ps-5">
        {issues.map(({ location, disposition, reason }, index) => (
          <li key={index} className="wrap-anywhere">
            {t("issueDetails", { location: formatLocation(t, location, sheet), disposition: t(disposition), reason })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ImportPreviewView({ preview }: { preview: ImportPreview }) {
  const { columns, issues, range, sample, sheet, totals } = preview;
  return (
    <div
      data-slot="docblocks/database-import-preview"
      className="flex min-w-0 flex-col gap-3 rounded-md border border-border p-3 text-sm"
    >
      <VerifiedRange range={range} sheet={sheet} />
      <PreviewTotals totals={totals} />
      <PreviewSample columns={columns} sample={sample} sheet={sheet} />
      <PreviewIssues issues={issues} sheet={sheet} />
    </div>
  );
}

export { ImportPreviewView };
