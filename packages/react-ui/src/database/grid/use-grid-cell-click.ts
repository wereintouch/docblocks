import { useRef } from "react";
import type { MouseEvent } from "react";

function plainCellEvent(event: MouseEvent<HTMLDivElement>) {
  if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
  // Portaled pickers bubble through React, not through the cell's DOM.
  const target = event.target;
  return target instanceof Element && event.currentTarget.contains(target) && !target.closest("a, input, textarea");
}

/** Selection changes on pointerdown; only a completed click can activate a cell. */
function useGridCellClick(selectedCells: Set<string>, readOnly: boolean) {
  const armed = useRef<string | null>(null);
  const activated = useRef<string | null>(null);
  const soleSelection = (key: string) => selectedCells.size === 1 && selectedCells.has(key);
  function arm(key: string) {
    armed.current = soleSelection(key) ? key : null;
    return armed.current !== null;
  }
  function cancel() {
    armed.current = null;
  }
  function acceptCellClick(key: string, event: MouseEvent<HTMLDivElement>) {
    if (readOnly || !plainCellEvent(event)) return false;
    // Native double-clicks already delivered their clicks. A standalone
    // activation without a pointer sequence has no click count.
    if (event.type === "dblclick") {
      const handled = activated.current === key;
      activated.current = null;
      return !handled && event.detail === 0;
    }
    if (event.detail <= 1) activated.current = null;
    const eligible = armed.current === key;
    cancel();
    if (!eligible || activated.current === key || !soleSelection(key)) return false;
    activated.current = key;
    return true;
  }
  return { arm, cancel, acceptCellClick };
}

export { plainCellEvent, useGridCellClick };
