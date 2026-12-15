import { createPortal } from "react-dom";

import type { ReactNode } from "react";

interface BoardDragGhostProps {
  rect: { left: number; top: number; width: number };
  children: ReactNode;
  reducedMotion: boolean;
  background: string;
}

function BoardDragGhost({ rect, children, reducedMotion, background }: BoardDragGhostProps) {
  return createPortal(
    <div
      aria-hidden="true"
      inert
      data-slot="docblocks/board-drag-ghost"
      className="
        pointer-events-none fixed z-modal rounded-md border border-border bg-muted p-3 pb-9 text-left shadow-lg
      "
      style={{
        backgroundColor: background,
        left: rect.left,
        top: rect.top,
        width: rect.width,
        transform: reducedMotion ? undefined : "scale(1.02)",
      }}
    >
      {children}
    </div>,
    document.body
  );
}

export { BoardDragGhost };
