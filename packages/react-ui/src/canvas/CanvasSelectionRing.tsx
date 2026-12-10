function CanvasSelectionRing() {
  return (
    <svg
      data-slot="docblocks/canvas-selection-ring"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
    >
      <rect
        x="0"
        y="0"
        width="100%"
        height="100%"
        fill="none"
        stroke="var(--docblocks-canvas-selection-border-color)"
        strokeWidth="var(--docblocks-canvas-selection-border-width)"
      />
    </svg>
  );
}

export { CanvasSelectionRing };
