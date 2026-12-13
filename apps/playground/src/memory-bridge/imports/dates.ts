import { isCanonicalDate } from "docblocks-react-ui/formula";

import { localInstant, timezoneFormatter } from "../conversion-timezone";

const DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"] as const;
const LOCAL_TIME = /^(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?$/;

function importDate(raw: string, format: string | undefined): string | undefined {
  if ((format === undefined || format === "YYYY-MM-DD") && isCanonicalDate(raw)) return raw;
  if (format === undefined || format === "YYYY-MM-DD") return undefined;
  const pattern = format === "DD.MM.YYYY" ? /^(\d{2})\.(\d{2})\.(\d{4})$/ : /^(\d{2})\/(\d{2})\/(\d{4})$/;
  const match = pattern.exec(raw);
  if (!match) return undefined;
  const [, first, second, year] = match;
  const date = format === "MM/DD/YYYY" ? `${year}-${first}-${second}` : `${year}-${second}-${first}`;
  return isCanonicalDate(date) ? date : undefined;
}

function importLocalInstant(raw: string, format: string | undefined, timezone: string | undefined) {
  const match = /^(\S+)[T ](\S+)$/.exec(raw);
  const date = importDate(match?.[1] ?? raw, format);
  const time = match?.[2] ?? "00:00";
  const parts = LOCAL_TIME.exec(time);
  if (!date || !parts || Number(parts[1]) > 23 || Number(parts[2]) > 59 || Number(parts[3] ?? 0) > 59)
    return { reason: "invalid_timestamptz" };
  if (timezone === undefined) return { reason: "invalid_timestamptz" };
  return localInstant(
    `${date}T${parts[1]}:${parts[2]}:${parts[3] ?? "00"}${parts[4] ?? ""}`,
    timezoneFormatter(timezone)
  );
}

export { DATE_FORMATS, importDate, importLocalInstant };
