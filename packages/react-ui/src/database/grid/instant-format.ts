/** The instant display's formatters: the UI locale's medium date + the
 *  short time (the system columns' stand, the date-and-time cells' stand)
 *  and the medium date alone (the date cells / the date-only values). The
 *  formatters are cached per locale (a grid renders one instance per
 *  locale, not one per cell). */
const INSTANT_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const DAY_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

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

/** The day's formatter (the UI locale's medium date, no time). */
function dayFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = DAY_FORMATTERS.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    DAY_FORMATTERS.set(locale, formatter);
  }
  return formatter;
}

export { dayFormatter, instantFormatter };
