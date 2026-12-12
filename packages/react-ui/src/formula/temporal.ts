/**
 * The strict temporal domain of the formula boundary. The `date` is a
 * calendar day (Gregorian, years 0001-9999). The `timestamptz` input is
 * `YYYY-MM-DDTHH:MM:SS[.fraction](Z|±HH:MM)` with an uppercase `T` / `Z`,
 * hours 00-23, minutes / seconds 00-59, a 1-6 digit fraction (right-padded,
 * never rounded) and an offset of hours 00-23 / minutes 00-59; no naive
 * time, named zone, whitespace, `24:00`, leap second or a UTC year outside
 * 0001-9999 after the offset conversion. Comparisons stand microsecond
 * instants; results normalize to the canonical `Z` form (six fractional
 * digits exactly when the microseconds are nonzero).
 */

const TIMESTAMPTZ_GRAMMAR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const DATE_GRAMMAR = /^\d{4}-\d{2}-\d{2}$/;

/** The day's bounds per month (the February's leap stand). */
function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** The days from `0001-01-01` to `1970-01-01` (the civil algorithm's
 * epoch anchor over our 0001-based day count). */
const EPOCH_ANCHOR = 719_162;

/** The days since `0001-01-01` for a valid calendar date. */
function civilToDays(year: number, month: number, day: number): number {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  // The civil algorithm's days from `1970-01-01` (the year's March anchor),
  // shifted to the `0001-01-01`'s day.
  return era * 146097 + doe - 719_468 + EPOCH_ANCHOR;
}

/** The civil date over the days since `0001-01-01` (the 0001-9999's stand). */
function daysToCivil(days: number): { year: number; month: number; day: number } {
  // The civil algorithm's day over the `1970-01-01`'s epoch (+719468),
  // built from our `0001-01-01`-based day count.
  const z = days - EPOCH_ANCHOR + 719_468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146000)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return { year, month, day };
}

/** Parses a two-digit / bare field's decimal within the bounds. */
function parseField(raw: string, max: number): number {
  const value = Number(raw);
  return value >= 0 && value <= max ? value : -1;
}

/** Parses a calendar date's fields (the year / month / day bounds + the
 * month's day's bound). */
function parseCalendar(raw: string): { year: number; month: number; day: number } | undefined {
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return undefined;
  }
  return { year, month, day };
}

const DAY_MICROS = 86_400_000_000n;
const MIN_INSTANT = 0n;
const MAX_INSTANT = BigInt(civilToDays(9999, 12, 31)) * DAY_MICROS + 86_399_999_999n;

/** The timestamptz's strict parse: the grammar, the fields, the calendar
 * and the UTC year's bounds (the offset conversion is inclusive). */
function parseTimestamptzInstant(value: string): bigint | undefined {
  if (!TIMESTAMPTZ_GRAMMAR.test(value)) return undefined;
  const calendar = parseCalendar(value.slice(0, 10));
  if (calendar === undefined) return undefined;
  const hours = parseField(value.slice(11, 13), 23);
  const minutes = parseField(value.slice(14, 16), 59);
  const seconds = parseField(value.slice(17, 19), 59);
  if (hours < 0 || minutes < 0 || seconds < 0) return undefined;
  let cursor = 19;
  let fractionMicros = 0;
  if (value[19] === ".") {
    const rest = value.slice(20);
    const marker = rest.search(/[Z+-]/);
    fractionMicros = Number(rest.slice(0, marker).padEnd(6, "0"));
    cursor = 20 + marker;
  }
  let offsetMicros = 0n;
  if (value[cursor] !== "Z") {
    const sign = value[cursor] === "-" ? -1n : 1n;
    const offsetHours = parseField(value.slice(cursor + 1, cursor + 3), 23);
    const offsetMinutes = parseField(value.slice(cursor + 4, cursor + 6), 59);
    if (offsetHours < 0 || offsetMinutes < 0) return undefined;
    offsetMicros = sign * BigInt(offsetHours * 3600 + offsetMinutes * 60) * 1_000_000n;
  }
  const localMicros =
    BigInt(civilToDays(calendar.year, calendar.month, calendar.day)) * DAY_MICROS +
    BigInt(hours * 3600 + minutes * 60 + seconds) * 1_000_000n +
    BigInt(fractionMicros);
  const instant = localMicros - offsetMicros;
  return instant < MIN_INSTANT || instant > MAX_INSTANT ? undefined : instant;
}

/** The canonical's `Z` form over a microsecond instant (the six digits'
 * stand when the microseconds are nonzero). */
function formatTimestamptz(instant: bigint): string {
  const days = Number(instant / DAY_MICROS);
  const micros = Number(instant % DAY_MICROS);
  const { year, month, day } = daysToCivil(days);
  const secondsOfDay = Math.floor(micros / 1_000_000);
  const fractionMicros = micros % 1_000_000;
  const two = (value: number) => value.toString().padStart(2, "0");
  const base =
    `${year.toString().padStart(4, "0")}-${two(month)}-${two(day)}` +
    `T${two(Math.floor(secondsOfDay / 3600))}:${two(Math.floor(secondsOfDay / 60) % 60)}:${two(secondsOfDay % 60)}`;
  return fractionMicros === 0 ? `${base}Z` : `${base}.${fractionMicros.toString().padStart(6, "0")}Z`;
}

/** The date's canonical check (the grammar + the calendar's bounds). */
function isCanonicalDate(value: string): boolean {
  return DATE_GRAMMAR.test(value) && parseCalendar(value) !== undefined;
}

/** The date's day's number (the calendar comparison's stand). */
function dateToDays(value: string): number {
  const calendar = parseCalendar(value)!;
  return civilToDays(calendar.year, calendar.month, calendar.day);
}

/** The timestamptz's normalization to the canonical's `Z` form (the input
 * grammar's stand over the formula boundary, the offset applied). */
function normalizeTimestamptz(value: string): string | undefined {
  const instant = parseTimestamptzInstant(value);
  return instant === undefined ? undefined : formatTimestamptz(instant);
}

/** The timestamptz's instant comparison (microseconds, the offset applied). */
function compareTimestamptz(a: string, b: string): number {
  const instantA = parseTimestamptzInstant(a)!;
  const instantB = parseTimestamptzInstant(b)!;
  if (instantA < instantB) return -1;
  if (instantA > instantB) return 1;
  return 0;
}

export { compareTimestamptz, dateToDays, isCanonicalDate, normalizeTimestamptz };
