/** The many-value ref cell (the multi-enum / the row links): the edit's
 *  checkbox list / the display's chip train over the ref table's options.
 *  The non-ref array keeps the raw join (the lenient stand). */
import type { BridgeColumn } from "../../bridge";
import { DATABASE_ROW_HEIGHT_LINES } from "../row-height";
import type { DatabaseRowHeight } from "../row-height";
import { CellDisplay } from "./CellDisplay";
import { RefMultiEditor } from "./RefMultiEditor";
import { RefValueChips } from "./RefValueChips";
import type { RefOption } from "./models";

interface RefManyValueProps {
  column: BridgeColumn;
  /** The committed value (the editor's array; the legacy scalar is the
   *  lenient read, not the state). */
  values: string[];
  options: RefOption[];
  /** The ref table's first load: the chips stand the skeletons. */
  loading: boolean;
  editing: boolean;
  onCommit: (value: unknown, expectedRevision?: string) => void;
  onEditEnd: () => void;
  /** The resolved data-row height preset (the chips' line clamp). */
  rowHeight?: DatabaseRowHeight;
}

function RefManyValue({
  column,
  values,
  options,
  loading,
  editing,
  onCommit,
  onEditEnd,
  rowHeight = "normal",
}: RefManyValueProps) {
  const lines = DATABASE_ROW_HEIGHT_LINES[rowHeight];
  // The non-ref array keeps the raw join (the lenient stand).
  if (column.refKind === undefined) return <CellDisplay text={values.join(", ")} lines={lines} />;
  // The edit stands the popover's checkbox list (the toggle commits
  // immediately — one `updateRow` per option, the draft stands none).
  if (editing) {
    return (
      <RefMultiEditor values={values} options={options} loading={loading} onCommit={onCommit} onEditEnd={onEditEnd} />
    );
  }
  return <RefValueChips values={values} options={options} fade lines={lines} loading={loading} />;
}

export { RefManyValue };
export type { RefManyValueProps };
