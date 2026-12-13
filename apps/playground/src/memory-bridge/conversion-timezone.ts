import { BridgeError } from "docblocks-react-ui";
import { isCanonicalDate } from "docblocks-react-ui/formula";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const SECOND_MS = 1_000;
const MIDNIGHT = "T00:00:00";
const OFFSET = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/;

type Midnight = { value: string } | { reason: "nonexistent_midnight" | "ambiguous_midnight" | "invalid_timestamptz" };

function timezoneFormatter(timezone: string | undefined): Intl.DateTimeFormat {
  if (timezone === undefined || timezone === "") {
    throw new BridgeError("validation", "Date and instant conversion requires an explicit time zone.", {
      details: { reason: "timezone_required" },
    });
  }
  try {
    if (typeof timezone !== "string") throw new RangeError("Invalid time zone.");
    return new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new BridgeError("validation", "The time zone is not recognized.", {
      details: { reason: "invalid_timezone" },
    });
  }
}

function offsetAt(zone: Intl.DateTimeFormat, instant: number): number {
  const name = zone.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;
  if (name === "GMT") return 0;
  const match = name?.match(OFFSET);
  if (match === undefined || match === null) return NaN;
  const [, sign, hours, minutes, seconds = "0"] = match;
  return (sign === "-" ? -1 : 1) * ((Number(hours) * 60 + Number(minutes)) * MINUTE_MS + Number(seconds) * SECOND_MS);
}

function localInstant(localText: string, zone: Intl.DateTimeFormat): Midnight {
  const local = Date.parse(`${localText}Z`);
  // Probe both sides of an offset change and round-trip each candidate.
  const offsets = new Set([offsetAt(zone, local - DAY_MS), offsetAt(zone, local), offsetAt(zone, local + DAY_MS)]);
  const candidates = [...offsets]
    .map((offset) => local - offset)
    .filter((instant) => Number.isFinite(instant) && instant + offsetAt(zone, instant) === local);
  if (candidates.length === 0) return { reason: "nonexistent_midnight" };
  if (candidates.length !== 1) return { reason: "ambiguous_midnight" };
  const utc = new Date(candidates[0]!).toISOString();
  if (!isCanonicalDate(utc.slice(0, 10))) return { reason: "invalid_timestamptz" };
  return { value: utc.replace(".000Z", "Z") };
}

function dateAtMidnight(date: string, zone: Intl.DateTimeFormat): Midnight {
  return localInstant(`${date}${MIDNIGHT}`, zone);
}

function dateOfMidnight(instant: string, zone: Intl.DateTimeFormat): Midnight | { reason: "not_local_midnight" } {
  if (instant.includes(".")) return { reason: "not_local_midnight" };
  const utc = Date.parse(instant);
  const offset = offsetAt(zone, utc);
  if (!Number.isFinite(offset)) return { reason: "invalid_timestamptz" };
  const local = new Date(utc + offset).toISOString();
  const date = local.slice(0, 10);
  if (!local.endsWith(`${MIDNIGHT}.000Z`) || !isCanonicalDate(date)) return { reason: "not_local_midnight" };
  const roundTrip = dateAtMidnight(date, zone);
  if ("reason" in roundTrip) return roundTrip;
  return roundTrip.value === instant ? { value: date } : { reason: "not_local_midnight" };
}

export { dateAtMidnight, dateOfMidnight, localInstant, timezoneFormatter };
