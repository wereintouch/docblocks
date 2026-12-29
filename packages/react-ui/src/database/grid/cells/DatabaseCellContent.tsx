/**
 * The cell's content's stand over the column's annotation (the per-type's
 * editors — the display / the edit stand per the value input's kind, the
 * ref value's stand — the many cardinality's chips / the checkbox list).
 */
import { useTranslation } from "react-i18next";

import type { ReactNode } from "react";

import type { BridgeColumn, BridgeColumnAnnotation } from "../../bridge";
import { DATABASE_ROW_HEIGHT_LINES } from "../row-height";
import type { DatabaseRowHeight } from "../row-height";
import { systemCellText } from "../system-columns";
import type { RefTableData } from "../use-ref-tables";
import { CellDisplay } from "./CellDisplay";
import { ContactCell } from "./ContactCell";
import { BooleanCell, DateCell, DateTimeCell, NumberCell } from "./DatabaseCellPickers";
import { EnumPicker } from "./EnumPicker";
import { RefManyValue } from "./RefManyValue";
import { RowLinkChips } from "./RowLinkChips";
import { RowLinkPicker } from "./RowLinkPicker";
import { contactKind } from "./contact-value";
import type { RefOption } from "./models";
import { useCellContentActions } from "./use-cell-content-actions";

interface DatabaseCellContentProps {
  rowId: string;
  column: BridgeColumn;
  value: unknown;
  editing: boolean;
  singleSelected: boolean;
  /** The boolean's press stand (the grid's ref: the toggle's guards). */
  booleanPress: { current: { armed: boolean; toggledTs: number } };
  /** The ref table's data (the enum's dict options + the row-link's displays). */
  refTableData?: RefTableData;
  annotation: BridgeColumnAnnotation;
  empty: boolean;
  isText: boolean;
  dateValue: Date | null;
  rawValue: string;
  onChange: (value: unknown, expectedRevision?: string) => void;
  onEditEnd: () => void;
  textDraft: string | null;
  setTextDraft: (draft: string) => void;
  cancelTextDraft: () => void;
  draftDate: Date | null;
  setDraftDate: (date: Date | null) => void;
  draftTime: string | null;
  setDraftTime: (time: string | null) => void;
  commitDateTime: () => void;
  closeCommittedRef: { current: boolean };
  dateTimeCancelledRef: { current: boolean };
  /** The resolved data-row height preset (the text cell's line-clamp). */
  rowHeight?: DatabaseRowHeight;
}

function DatabaseCellContent({
  rowId,
  column,
  value,
  editing,
  singleSelected,
  booleanPress,
  refTableData,
  annotation,
  empty,
  isText,
  dateValue,
  rawValue,
  onChange,
  onEditEnd,
  textDraft,
  setTextDraft,
  cancelTextDraft,
  draftDate,
  setDraftDate,
  draftTime,
  setDraftTime,
  commitDateTime,
  closeCommittedRef,
  dateTimeCancelledRef,
  rowHeight = "normal",
}: DatabaseCellContentProps) {
  const { i18n } = useTranslation("database");
  // The hook stands over the cell's render unconditionally (the branch's
  // inputs change over the value's kind); the closures stay out of the branch.
  const {
    noOp,
    clearValue,
    dateOnOpenChange,
    onDateSelect,
    onDateTimeDaySelect,
    dateTimeOnOpenChange,
    cancelDateTimeDraft,
    onDateTimePopoverKeyDown,
    onCheckboxPress,
  } = useCellContentActions({
    value,
    onChange,
    onEditEnd,
    setDraftDate,
    commitDateTime,
    closeCommittedRef,
    dateTimeCancelledRef,
    booleanPress,
  });
  const lines = DATABASE_ROW_HEIGHT_LINES[rowHeight];
  const contact = contactKind(column.type);
  if (contact !== undefined && column.system === undefined && column.refKind === undefined) {
    return (
      <ContactCell
        kind={contact}
        label={column.name}
        value={typeof value === "string" ? value : ""}
        lines={lines}
        editing={editing}
        draft={textDraft ?? ""}
        onDraftChange={setTextDraft}
        onEnd={onEditEnd}
        onCancel={cancelTextDraft}
      />
    );
  }
  // The ref table's stand (the enum's options — the option's row id stands
  // the value, the display stands the label (the dict's legacy PK-as-label
  // stand stands the display too), the `color` column stands the chip's
  // color; the row-link's displays — the dead row id keeps the raw stand,
  // the lenient read).
  const refRowIds = refTableData?.rowIds ?? [];
  // The entry's first load: the ref cells stand the skeletons (the raw
  // row ids never render over the load; the loaded-but-missing id keeps
  // the lenient raw stand).
  const refLoading = refTableData?.loading === true;
  const refDisplays = refTableData?.displays ?? {};
  if (column.refKind === "row" && !editing && !empty && (!refLoading || refTableData?.denied || column.refMany)) {
    return <RowLinkChips column={column} data={refTableData} value={value} lines={lines} />;
  }
  const refOptions: RefOption[] = refRowIds.map((rowId) => ({
    value: rowId,
    label: refDisplays[rowId] ?? rowId,
    color: refTableData?.colors[rowId],
  }));

  let content: ReactNode;
  const isManyRef = column.refKind !== undefined && column.refMany === true;
  // The ref value's stand (the many cardinality): the empty / the legacy
  // scalar value normalizes to the array (the editor's commit stands the
  // array always — the single scalar is the lenient read, not the state).
  const refValues = Array.isArray(value)
    ? value.map((item) => String(item))
    : isManyRef && value !== undefined && value !== null && String(value) !== ""
      ? [String(value)]
      : [];
  if (isManyRef || Array.isArray(value)) {
    // The many cardinality (the multi-enum / the row-links): the edit is
    // the popover's checkbox list, the display the option's chip train (the
    // non-ref array keeps the raw join — the lenient stand).
    content = (
      <RefManyValue
        column={column}
        values={refValues}
        options={refOptions}
        loading={refLoading}
        editing={editing}
        onCommit={onChange}
        onEditEnd={onEditEnd}
        rowHeight={rowHeight}
      />
    );
  } else if (column.system !== undefined) {
    // The system column's stand (the id / the created / the updated): the
    // value comes from the row's own system field and stands read-only —
    // the id in the monospace, the instants over the UI locale and the
    // browser's time zone.
    content = (
      <CellDisplay
        data-system={column.system}
        text={systemCellText(column, value, i18n.language)}
        mono={column.system === "id"}
        lines={lines}
      />
    );
  } else {
    switch (annotation.valueInput) {
      case "number":
        content = (
          <NumberCell
            column={column}
            empty={empty}
            editing={editing}
            rawValue={rawValue}
            textDraft={textDraft}
            setTextDraft={setTextDraft}
            onEnd={onEditEnd}
            onCancel={cancelTextDraft}
          />
        );
        break;
      case "date":
        content = (
          <DateCell
            dateValue={dateValue}
            editing={editing}
            dateOnOpenChange={dateOnOpenChange}
            onDateSelect={onDateSelect}
          />
        );
        break;
      case "datetime":
        content = (
          <DateTimeCell
            rowId={rowId}
            column={column}
            dateValue={dateValue}
            editing={editing}
            draftDate={draftDate}
            draftTime={draftTime}
            setDraftTime={setDraftTime}
            onDateTimeDaySelect={onDateTimeDaySelect}
            dateTimeOnOpenChange={dateTimeOnOpenChange}
            onDateTimePopoverKeyDown={onDateTimePopoverKeyDown}
            cancelDateTimeDraft={cancelDateTimeDraft}
          />
        );
        break;
      case "boolean":
        content = (
          <BooleanCell
            column={column}
            value={value}
            editing={editing}
            singleSelected={singleSelected}
            onCheckboxPress={onCheckboxPress}
            noOp={noOp}
          />
        );
        break;
      case "enum":
        content = (
          <EnumPicker
            options={refOptions}
            current={value === undefined || value === null ? null : String(value)}
            loading={refLoading}
            open={editing}
            onPick={onChange}
            onClear={clearValue}
            onEditEnd={onEditEnd}
          />
        );
        break;
      case "row-link":
        content = (
          <RowLinkPicker
            rowIds={refRowIds}
            displays={refDisplays}
            current={empty ? "" : rawValue}
            loading={refLoading}
            open={editing}
            onPick={onChange}
            onClear={clearValue}
            onEditEnd={onEditEnd}
          />
        );
        break;
      default:
        // The multi-line stand (the text's cell): the edit stands the
        // floating editor over the cell (a portaled layer: the top edge
        // over the cell's top edge, the box's
        // 6 rows stand over the rows below — the rows keep their fixed
        // track, the layout stands no shift). The display stands none while
        // the edit is open (the duplication is out), the Enter stands the
        // soft break (the raw \n — no commit), the close (the blur / the
        // session's teardown) commits the draft in one updateRow, the
        // Escape cancels (no write).
        content = editing && isText ? null : <CellDisplay text={empty ? "" : String(value)} lines={lines} />;
    }
  }
  return content;
}

export { DatabaseCellContent };
