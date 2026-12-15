import type { BridgeColumn } from "../bridge";
import { OptionPickerList } from "../grid/cells/OptionPickerList";
import { RowLinkPickerList } from "../grid/cells/RowLinkPicker";
import type { RefTableData } from "../grid/use-ref-tables";

interface Props {
  column: BridgeColumn;
  data: RefTableData;
  selected: string[];
  setSelected: (next: string[]) => void;
  onPick: () => void;
}

function CardReferencePicker({ column, data, selected, setSelected, onPick }: Props) {
  const select = (id: string) => setSelected([id]);
  const clear = () => setSelected([]);
  const single = { onPick: select, onEditEnd: onPick, onClear: clear };
  function toggle(id: string) {
    setSelected(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  }
  if (column.refKind === "row" && !column.refMany) {
    return <RowLinkPickerList rowIds={data.rowIds} displays={data.displays} {...single} />;
  }
  const options = data.rowIds.map((id) => ({ value: id, label: data.displays[id] ?? id, color: data.colors[id] }));
  return (
    <OptionPickerList
      {...single}
      options={options}
      multi={!!column.refMany}
      values={selected}
      currentEmpty={!selected.length}
      onToggle={toggle}
      onClear={column.refMany ? undefined : clear}
    />
  );
}

export { CardReferencePicker };
