import { memo } from "react";

import { BlockNodeView, FlatBlockView, type FlatNode } from "../blocks";
import { useEditorContext } from "../editor-provider";
import { RowOverlayContext } from "../shared/providers/row-overlay-context";
import { useRowSelected, useRowSelector } from "../state";

/** The block stays mounted for find, range selection, caret restore and consumer anchors. */
const PageRow = memo(function PageRow({ node, preview }: { node: FlatNode; preview: number | null }) {
  const { store } = useEditorContext();
  const type = useRowSelector(store, node.id, "block", (state) => state.blocks[node.id]?.type);
  const selected = useRowSelected(store, node.id);
  const marker = node.kind ? "var(--docblocks-marker-width)" : "0px";
  const paddingLeft = `calc(${preview ?? node.indent} * var(--docblocks-nested-indent) + ${marker})`;
  return (
    <div
      data-slot="docblocks/row"
      data-windowed-row=""
      data-block-id={node.id}
      data-block-type={type}
      data-selected={selected ? "true" : undefined}
      data-divider={type === "divider" ? "true" : undefined}
      className="group/row relative"
      style={{ paddingLeft }}
    >
      <div>
        <RowOverlayContext.Provider value>
          <BlockNodeView node={node} flat renderBlock={FlatBlockView} />
        </RowOverlayContext.Provider>
      </div>
    </div>
  );
});

export { PageRow };
