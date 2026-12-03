/** The datetime cell's value parsing and the compact labels: the
 * canonical `YYYY-MM-DD[THH:mm[:ss]]` commit form and the backend's wire
 * instants (the ISO 8601 suffix `Z` / `±HH:MM` / the fractional seconds)
 * parsed to the local-calendar Date, the `dd.MM.yyyy HH:mm` display
 * label, and the commit's wire form. */
import { format, parse } from "date-fns";

/** The local-calendar day (the year / month / date stand, the time is
 *  dropped) — the picker's draft stand. */
function dateOnly(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

/** The time stand (the hours / minutes / the seconds are not all zero). */
function hasTime(value: Date): boolean {
  return value.getHours() !== 0 || value.getMinutes() !== 0 || value.getSeconds() !== 0;
}

/** The datetime cell's value (the canonical `YYYY-MM-DD[THH:mm[:ss]]`
 *  commit form or the backend's wire instant — an ISO 8601 suffix `Z` /
 *  `±HH:MM` / the fractional seconds) parsed to the local-calendar Date;
 *  null when absent / invalid. The wire's offset applies to the instant
 *  over the wire (the engine's `Date` reads it), not guessed locally. */
function parseCellDateTime(value: unknown): Date | null {
  const raw = value === undefined || value === null ? "" : String(value);
  if (raw === "") return null;
  if (raw.includes("T")) {
    const withSeconds = parse(raw, "yyyy-MM-dd'T'HH:mm:ss", new Date());
    if (!Number.isNaN(withSeconds.getTime())) return withSeconds;
    const withMinutes = parse(raw, "yyyy-MM-dd'T'HH:mm", new Date());
    if (!Number.isNaN(withMinutes.getTime())) return withMinutes;
  } else {
    const dateOnlyResult = parse(raw, "yyyy-MM-dd", new Date());
    if (!Number.isNaN(dateOnlyResult.getTime())) return dateOnlyResult;
  }
  // The backend's wire instants (an ISO 8601 suffix / the fractional
  // seconds) fall back to the engine's Date.parse — the offset applies to
  // the instant, so the local-calendar label stands the instant's local
  // representation.
  const instant = new Date(raw);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/** The datetime's compact label (`dd.MM.yyyy HH:mm` — the seconds stand
 *  only when they are not zero; the midnight zero stands the date only). */
function dateTimeLabel(value: Date): string {
  const base = format(value, "dd.MM.yyyy");
  if (!hasTime(value)) return base;
  const label = format(value, "HH:mm");
  return value.getSeconds() !== 0 ? `${base} ${label}:${format(value, "ss")}` : `${base} ${label}`;
}

/** The datetime's committed wire value (the "YYYY-MM-DD" base; the
 *  "THH:MM" part when the time is not the midnight zero; the ":SS" only
 *  when the seconds are not zero) — the cell's commit and the filter's
 *  value stand the same format (the bridge's match runs over the stored
 *  cell's strings). */
function formatCellDateTime(value: Date | null): string | null {
  if (value === null) return null;
  const base = format(value, "yyyy-MM-dd");
  if (!hasTime(value)) return base;
  const time = format(value, "HH:mm");
  return value.getSeconds() !== 0 ? `${base}T${time}:${format(value, "ss")}` : `${base}T${time}`;
}

export { dateOnly, dateTimeLabel, formatCellDateTime, hasTime, parseCellDateTime };
