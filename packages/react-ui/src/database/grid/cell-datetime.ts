/** The datetime cell's value parsing and the compact labels: the commit's
 * wire instant (the UTC's `YYYY-MM-DDTHH:mm:ssZ`), the backend's wire
 * instants (the ISO 8601 suffix `Z` / `±HH:MM` / the fractional seconds)
 * read as the instant over the local-calendar display, and the legacy's
 * offsetless stand (the former commit's form) kept over the local
 * calendar. */
import { format, parse } from "date-fns";

import { dayFormatter, instantFormatter } from "./instant-format";

/** The local-calendar day (the year / month / date stand, the time is
 *  dropped) — the picker's draft stand. */
function dateOnly(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

/** The time stand (the hours / minutes / the seconds are not all zero). */
function hasTime(value: Date): boolean {
  return value.getHours() !== 0 || value.getMinutes() !== 0 || value.getSeconds() !== 0;
}

/** The wire instant's offset suffix (the `Z` / the `±HH:MM` / the `±HHMM`
 *  stand) — the engine's Date applies it to the instant. */
const OFFSET_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/;

/** The datetime cell's value (the wire instant — the ISO 8601 suffix's /
 *  the fractional seconds' stand — or the legacy's offsetless stand /
 *  the date-only) parsed to the local-calendar Date; null when absent /
 *  invalid. The offset's suffix applies to the instant over the wire (the
 *  engine's `Date` reads it), not guessed locally; the offsetless stand
 *  keeps the local-calendar's parse (the former commit's form, the
 *  date-only's stand). */
function parseCellDateTime(value: unknown): Date | null {
  const raw = value === undefined || value === null ? "" : String(value);
  if (raw === "") return null;
  if (raw.includes("T") && OFFSET_SUFFIX.test(raw)) {
    // The wire instant: the offset's apply stands the instant — the
    // display stands the instant's local representation.
    const instant = new Date(raw);
    if (!Number.isNaN(instant.getTime())) return instant;
    return null;
  }
  if (raw.includes("T")) {
    const withSeconds = parse(raw, "yyyy-MM-dd'T'HH:mm:ss", new Date());
    if (!Number.isNaN(withSeconds.getTime())) return withSeconds;
    const withMinutes = parse(raw, "yyyy-MM-dd'T'HH:mm", new Date());
    if (!Number.isNaN(withMinutes.getTime())) return withMinutes;
  } else {
    const dateOnlyResult = parse(raw, "yyyy-MM-dd", new Date());
    if (!Number.isNaN(dateOnlyResult.getTime())) return dateOnlyResult;
  }
  // The bare shape's fallback over the engine's Date.parse (the
  // offsetless's tolerance's stand).
  const instant = new Date(raw);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/** The date cell's label: the UI locale's medium date (the system
 *  columns' date stand). */
function dateCellLabel(value: Date, locale: string): string {
  return dayFormatter(locale).format(value);
}

/** The datetime cell's label: the UI locale's medium date + the short
 *  time (the system columns' stand — no seconds); the midnight zero
 *  stands the date only. */
function dateTimeCellLabel(value: Date, locale: string): string {
  return hasTime(value) ? instantFormatter(locale).format(value) : dayFormatter(locale).format(value);
}

/** The datetime's committed wire value (the UTC's instant — the
 *  "YYYY-MM-DDTHH:mm:ssZ" stand over the entered local calendar: the
 *  browser's timezone is the only tz context the wire carries, and the
 *  backend's tz-less read of a wall-clock stand the shifted instant; the
 *  date-only stand when the time is the midnight zero) — the cell's commit
 *  and the filter's value stand the same format (the bridge's match runs
 *  over the stored cell's strings). */
function formatCellDateTime(value: Date | null): string | null {
  if (value === null) return null;
  if (!hasTime(value)) return format(value, "yyyy-MM-dd");
  return `${value.toISOString().slice(0, 19)}Z`;
}

export { dateCellLabel, dateOnly, dateTimeCellLabel, formatCellDateTime, hasTime, parseCellDateTime };
