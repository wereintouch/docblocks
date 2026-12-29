import type { TableStreamState } from "./table-stream-state";

/** Clears the current baseline before a reset or fatal shutdown. */
function resetStreamState(state: TableStreamState): void {
  state.inserts.reset();
  state.resetRowStructure();
  state.setRows([]);
  state.setPendingRow(null);
  state.setNextCursor(null);
  state.revisionsRef.current = new Map();
  state.descriptionRef.current = null;
  state.pageRef.current = { asOfSeq: 0, fingerprint: "" };
  state.setTable(null);
  state.setSummarySnapshot?.(undefined);
  state.setCapabilities([]);
  state.setNormalizedView(undefined);
}

export { resetStreamState };
