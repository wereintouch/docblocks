const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

function dateStyles(styles: Document | undefined): Set<number> {
  const result = new Set<number>();
  const xfs = styles?.getElementsByTagNameNS(MAIN, "cellXfs")[0];
  if (!xfs) return result;
  Array.from(xfs.children).forEach((xf, index) => {
    if (xf.namespaceURI === MAIN && xf.localName === "xf" && /^(14|15|16|17)$/.test(xf.getAttribute("numFmtId") ?? ""))
      result.add(index);
  });
  return result;
}

function dateValue(value: string, date1904: boolean): string {
  const text = value.trim();
  if (!/^[+-]?\d+(?:\.0+)?$/.test(text)) return value;
  const serial = Number(text);
  if (!Number.isSafeInteger(serial) || serial < (date1904 ? 0 : 1) || (!date1904 && serial === 60)) return value;
  const days = date1904 ? serial : serial - (serial > 60 ? 1 : 0);
  const time = Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 31) + days * 86_400_000;
  const date = new Date(time);
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999) return value;
  return date.toISOString().slice(0, 10);
}

export { dateStyles, dateValue };
