/**
 * The system columns' pure stand (the consumer's id / created / updated
 * columns): the value's source is the row's own system field — the id /
 * the created / the updated instant, never a stored cell — the display's
 * text (the id raw, the instants over the UI locale and the browser's time
 * zone), the localized label (the consumer's wire name is the identity,
 * not the label), and the write's gate (every write path skips a system
 * column).
 */
import type { BridgeColumn, ColumnSystem } from "../bridge";
import type { DatabaseTableRow } from "../use-database-table/models";

/** The `database` namespace's translator (the display labels' source). */
type ColumnLabelTranslator = (key: string) => string;

/** The instant formatters per locale (the module's cache — a grid renders
 *  one formatter's instance per locale, not one per cell). */
const INSTANT_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

/** The instant's formatter (the UI locale's medium date + the short time
 *  over the browser's time zone — the consumer's zone needs no wiring). */
function instantFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = INSTANT_FORMATTERS.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    INSTANT_FORMATTERS.set(locale, formatter);
  }
  return formatter;
}

/** The system column's stand (the read-only write gate). */
function isSystemColumn(column: BridgeColumn): boolean {
  return column.system !== undefined;
}

/** The system roles' catalog (the add-column menu's order). */
const SYSTEM_ROLES = ["id", "created", "updated"] as const satisfies readonly ColumnSystem[];

/** The show's create spec: the consumer maps the role to its own physical
 *  column, so the name and the type stand the wire's canonical values for
 *  a role the schema does not carry yet. */
function systemColumnSpec(role: ColumnSystem): BridgeColumn {
  return { id: `system-${role}`, name: role, type: role === "id" ? "text" : "timestamptz", system: role };
}

/** The roles the schema does not carry (the add-column menu's items): a
 *  shown role stands the consumer's wire column, a hidden one is absent. */
function absentSystemRoles(columns: readonly BridgeColumn[]): ColumnSystem[] {
  const shown = new Set(columns.flatMap((column) => (column.system === undefined ? [] : [column.system])));
  return SYSTEM_ROLES.filter((role) => !shown.has(role));
}

/** The column's display name: a system column stands the package's
 *  localized label (its wire name is the schema's identity), a plain
 *  column its own name. */
function columnDisplayName(column: BridgeColumn, t: ColumnLabelTranslator): string {
  switch (column.system) {
    case "id":
      return t("system.id");
    case "created":
      return t("system.created");
    case "updated":
      return t("system.updated");
    default:
      return column.name;
  }
}

/** The cell's value: a system column's stands the row's own system field,
 *  a plain column's the cells entry. */
function cellValueOf(row: DatabaseTableRow, column: BridgeColumn): unknown {
  switch (column.system) {
    case "id":
      return row.rowId;
    case "created":
      return row.createdAt;
    case "updated":
      return row.updatedAt;
    default:
      return row.cells[column.id];
  }
}

/** The instant's display text: the localized date and time; an
 *  unparseable value keeps its raw text (the lenient read). */
function systemInstantText(value: unknown, locale: string): string {
  if (value === undefined || value === null || value === "") return "";
  const instant = value instanceof Date ? value : new Date(typeof value === "number" ? value : String(value));
  if (Number.isNaN(instant.getTime())) return String(value);
  return instantFormatter(locale).format(instant);
}

/** The system cell's display / clipboard text (the one formatter for both
 *  — the copied text stands the cell's own display). */
function systemCellText(column: BridgeColumn, value: unknown, locale: string): string {
  if (column.system === "id") return value === undefined || value === null ? "" : String(value);
  return systemInstantText(value, locale);
}

export {
  absentSystemRoles,
  cellValueOf,
  columnDisplayName,
  instantFormatter,
  isSystemColumn,
  systemCellText,
  systemColumnSpec,
  systemInstantText,
  SYSTEM_ROLES,
};
