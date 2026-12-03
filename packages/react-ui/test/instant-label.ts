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

export { dayLabel, instantLabel };
