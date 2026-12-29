const ROW_WINDOW_THRESHOLD = 64;
const ROW_WINDOW_OVERSCAN = 8;

function gridRowWindow(count: number, top: number, height: number, rowHeight: number): [number, number] {
  if (count <= ROW_WINDOW_THRESHOLD) return [0, count];
  const start = Math.max(0, Math.min(count, Math.floor(Math.max(0, top) / rowHeight) - ROW_WINDOW_OVERSCAN));
  const end = Math.min(count, Math.ceil(Math.max(0, top + height) / rowHeight) + ROW_WINDOW_OVERSCAN);
  return [start, Math.max(start, end)];
}

// Use a mounted row as a ruler even when the keyboard cursor is off-window.
function revealGridRow(table: HTMLElement, index: number) {
  const scroller = table.closest<HTMLElement>('[data-slot="docblocks/database-grid"]');
  const sample = table.querySelector<HTMLElement>('[data-slot="docblocks/database-cell"][data-row]');
  if (!scroller || !sample) return;
  const rect = sample.getBoundingClientRect();
  const top = rect.top + (index - Number(sample.dataset.row)) * rect.height;
  const viewport = scroller.getBoundingClientRect();
  const header = table.querySelector<HTMLElement>('[data-slot="docblocks/database-header-cell"]');
  const first = viewport.top + (header?.getBoundingClientRect().height ?? 0);
  const footer = table.querySelector<HTMLElement>('[data-slot="docblocks/database-summaries"]');
  const bottom = viewport.top + scroller.clientHeight - (footer?.getBoundingClientRect().height ?? 0);
  if (top < first) scroller.scrollTop += top - first;
  else if (top + rect.height > bottom) scroller.scrollTop += top + rect.height - bottom;
}

/** Headers stay mounted even when the target row is outside the virtual window. */
function revealGridColumn(table: HTMLElement, index: number) {
  const frozen = Number(table.dataset.frozenCount ?? 0);
  if (index < frozen) return;
  const scroller = table.closest<HTMLElement>('[data-slot="docblocks/database-grid"]');
  const headers = table.querySelectorAll<HTMLElement>('[data-slot="docblocks/database-header-cell"]');
  const rect = headers[index]?.getBoundingClientRect();
  if (!scroller || !rect) return;
  const viewport = scroller.getBoundingClientRect();
  const left = headers[frozen - 1]?.getBoundingClientRect().right ?? viewport.left;
  const right = viewport.left + scroller.clientWidth;
  if (right <= left) return;
  if (rect.left < left || rect.width > right - left) scroller.scrollLeft += rect.left - left;
  else if (rect.right > right) scroller.scrollLeft += rect.right - right;
}

export { gridRowWindow, revealGridColumn, revealGridRow };
