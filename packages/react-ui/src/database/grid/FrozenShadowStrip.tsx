/** The frozen group's separator shadow strip: the sticky zero-size anchor
 *  keeps the strip at the scrollport's left edge, the strip stands the
 *  frozen group's width and casts the shadow from its right edge. The strip
 *  sits above the unfrozen cells and below the sticky frozen ones, so the
 *  shadow shows past the frozen edge (the shadow under the frozen group's
 *  own cells is covered). The pointer stands off; the caller owns the
 *  scroll-position gate and the strip's height. */
interface FrozenShadowStripProps {
  /** The strip stands (the content has scrolled under the frozen group). */
  visible: boolean;
  /** The frozen group's width (px — the strip's right edge). */
  width: number;
  /** The strip's height (px — the header row and the rows). */
  height: number;
}

function FrozenShadowStrip({ visible, width, height }: FrozenShadowStripProps) {
  if (!visible || height <= 0) return null;
  return (
    <div aria-hidden className="pointer-events-none sticky top-0 left-0 z-10 h-0 w-0">
      <div
        data-slot="docblocks/database-frozen-shadow"
        style={{ width, height, boxShadow: "var(--docblocks-database-frozen-shadow)" }}
        className="pointer-events-none absolute top-0 left-0"
      />
    </div>
  );
}

export { FrozenShadowStrip };
export type { FrozenShadowStripProps };
