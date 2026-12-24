import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import type { SelectionRef } from "../../editor-provider";
import type { CanvasViewportState } from "../viewport";

type FocusClaim = { control: Element; ambiguous: boolean; valid: boolean; dispose: () => void };
const claims = new WeakMap<Element, Set<FocusClaim>>();

function useCanvasAccess(
  viewMode: boolean,
  viewport: CanvasViewportState,
  selection: SelectionRef,
  containerRef: RefObject<HTMLDivElement | null>,
  dropCanvasSessions: () => void,
  setSpacePan: (value: boolean) => void,
  cardPressRef: RefObject<boolean>
) {
  const previous = useRef(viewMode);
  const claimRef = useRef<FocusClaim | null>(null);
  useLayoutEffect(() => () => claimRef.current?.dispose(), []);
  useLayoutEffect(() => {
    if (previous.current === viewMode) return;
    previous.current = viewMode;
    if (!viewMode) {
      const claim = claimRef.current;
      claimRef.current = null;
      if (claim) {
        queueMicrotask(() => {
          const canvas = containerRef.current;
          const active = canvas?.ownerDocument.activeElement;
          if (
            !previous.current &&
            claim.valid &&
            !claim.ambiguous &&
            canvas?.isConnected &&
            (active === claim.control || active === canvas.ownerDocument.body)
          ) {
            canvas.focus();
          }
          claim.dispose();
        });
      }
      return;
    }
    const canvas = containerRef.current;
    const document = canvas?.ownerDocument;
    const active = document?.activeElement;
    const selected = selection.view?.get().kind === "blocks";
    const editing =
      viewport.shapeTextEditing !== null ||
      viewport.canvasTextEditing !== null ||
      viewport.connectorLabelEditing !== null;
    const editingFocus =
      canvas?.contains(active ?? null) &&
      active instanceof Element &&
      active.matches('[contenteditable="true"], input, textarea');
    if (canvas && document && active && (selected || editing || editingFocus)) {
      const control = canvas.contains(active) ? document.body : active;
      const group = claims.get(control) ?? new Set<FocusClaim>();
      const claim: FocusClaim = {
        control,
        ambiguous: group.size > 0,
        valid: true,
        dispose: () => {
          document.removeEventListener("focusin", onFocus);
          group.delete(claim);
        },
      };
      const onFocus = (event: FocusEvent) => {
        if (event.target !== control && event.target !== document.body) claim.valid = false;
      };
      for (const other of group) other.ambiguous = true;
      group.add(claim);
      claims.set(control, group);
      claimRef.current = claim;
      document.addEventListener("focusin", onFocus);
    }
    cardPressRef.current = false;
    dropCanvasSessions();
    viewport.setActiveTool(null);
    viewport.setPendingStand(null);
    viewport.setConnectorPreview(null);
    viewport.setConnectorHoverSnap(null);
    viewport.setPendingText(null);
    viewport.setShapeTextEditing(null);
    viewport.setCanvasTextEditing(null);
    viewport.setConnectorLabelEditing(null);
    viewport.setKbFocusId(null);
    viewport.setCycle(null);
    viewport.setCycleIndicator(null);
    setSpacePan(false);
    if (selection.view?.get().kind === "blocks") selection.view.set({ kind: "none" });
  });
}

export { useCanvasAccess };
