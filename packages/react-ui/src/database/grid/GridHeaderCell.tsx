import { memo } from "react";
import type { ComponentProps, RefObject } from "react";

import { HeaderCell } from "./HeaderCell";
import type { GridTableProps } from "./models";
import type { useGridColumnDrag } from "./use-grid-column-drag";
import type { useGridHeaderActions } from "./use-grid-header-actions";
import type { useGridSeamResize } from "./use-grid-seam-resize";

type Actions = ReturnType<typeof useGridHeaderActions> &
  Pick<GridTableProps, "convertColumn" | "onHeaderHeightReset"> &
  Pick<ReturnType<typeof useGridColumnDrag>, "onColumnPointerMove"> &
  Pick<ReturnType<typeof useGridSeamResize>, "onSeamPointerMove" | "onSeamPointerUp" | "onSeamPointerCancel">;

type Props = Omit<ComponentProps<typeof HeaderCell>, `on${string}` | "first"> & {
  actions: RefObject<Actions | null>;
  canConvert: boolean;
  canReset: boolean;
};

const GridHeaderCell = memo(function GridHeaderCell({ actions, canConvert, canReset, ...props }: Props) {
  const { column, colIndex, readOnly } = props;
  const settings = column.type === "rating" || (column.refKind !== undefined && column.refTableId !== undefined);
  return (
    <HeaderCell
      {...props}
      first={colIndex === 0}
      onDoubleClickReset={canReset ? () => actions.current?.onHeaderHeightReset?.() : undefined}
      onMenuChange={(open) => {
        if (!readOnly) actions.current?.columnMenuChange(column)(open);
      }}
      onRename={(name) => actions.current?.columnRename(column)(name)}
      onEditOptions={settings ? () => actions.current?.columnEditOptions(column)?.() : undefined}
      onConvert={canConvert ? () => actions.current?.convertColumn?.(column)?.() : undefined}
      onPinToggle={() => actions.current?.columnPinToggle(column)()}
      onHide={() => actions.current?.columnHide(column)()}
      onShow={() => actions.current?.columnShow(column)()}
      onDelete={() => actions.current?.columnDelete(column)()}
      onPointerDown={(event) => actions.current?.columnPointerDown(column)(event)}
      onResizePointerDown={(event) => actions.current?.seamPointerDownAt(colIndex)(event)}
      onResizePointerMove={(event) => actions.current?.onSeamPointerMove(event)}
      onResizePointerUp={(event) => actions.current?.onSeamPointerUp(event)}
      onResizePointerCancel={() => actions.current?.onSeamPointerCancel()}
      onPointerMove={(event) => actions.current?.onColumnPointerMove(event)}
      onPointerUp={(event) => actions.current?.columnPointerUp(column)(event)}
    />
  );
});

export { GridHeaderCell };
