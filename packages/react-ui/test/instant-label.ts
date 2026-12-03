/** The UI locale's instant labels (the grid's date / datetime displays):
 *  the medium date + the short time over the browser's time zone (the
 *  browser's locale's punctuation included — never a fixed mask). */
function instantLabel(instant: string, locale = "en"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(instant));
}

/** The day label (the date cells' display): the UI locale's medium date. */
function dayLabel(year: number, monthIndex: number, day: number, locale = "en"): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(year, monthIndex, day));
}

/** The datetime commit's wire instant (the UTC's canonical form over the
 *  entered local calendar — the engine's commit stand). The expectation is
 *  computed over the running process's time zone, never a fixed offset:
 *  the same calendar produces the same instant in the test and the code. */
function wireInstant(year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0): string {
  return `${new Date(year, month - 1, day, hours, minutes, seconds).toISOString().slice(0, 19)}Z`;
}

export { dayLabel, instantLabel, wireInstant };
