import { useTranslation } from "react-i18next";

import { Button } from "../../shared/ui";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import type { BoardLane, BoardViewPreferences, BridgeColumn } from "../bridge";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardCard } from "./BoardCard";
import { BoardCardFace } from "./BoardCardFace";
import type { useBoardActions } from "./use-board-actions";
import type { useBoardLanes } from "./use-board-lanes";

interface LaneProps {
  lane: BoardLane;
  lanes: BoardLane[];
  sorted: boolean;
  result: ReturnType<typeof useBoardLanes>;
  actions: ReturnType<typeof useBoardActions>;
  columns: BridgeColumn[];
  preferences: BoardViewPreferences;
  refs: RefTableDataMap;
}

function laneHeaderColor(color: string | undefined) {
  const match = color?.match(/^#([\da-f]{6})$/i);
  if (!match) return undefined;
  const value = Number.parseInt(match[1]!, 16);
  const channels = [value >> 16, (value >> 8) & 255, value & 255].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  return { backgroundColor: color, color: luminance > 0.179 ? "#000000" : "#ffffff" };
}

function BoardLaneColumn({ lane, lanes, sorted, result, actions, columns, preferences, refs }: LaneProps) {
  const { t } = useTranslation("databaseBoard");
  const page = result.lanes.get(lane.key);
  const label = lane.key === null ? t("unassigned") : lane.label;
  const more = () => result.loadMore(lane.key);
  const display = { columns, preferences, refs };
  const interactiveFace = columns.some(
    (column) =>
      column.refKind === "row" && (column.id === preferences.titleColumnId || preferences.fieldIds.includes(column.id))
  );
  return (
    <section
      aria-label={label}
      data-slot="docblocks/board-lane"
      data-lane-key={JSON.stringify(lane.key)}
      className="
        flex min-h-0 w-64 shrink-0 flex-col gap-2 self-stretch rounded-lg border border-border bg-transparent p-2
        data-[drop-target=true]:border-muted-foreground/60 data-[drop-target=true]:bg-muted/50
      "
    >
      <header
        className="flex items-center gap-2 rounded-md bg-muted px-2 py-1 text-foreground"
        style={laneHeaderColor(lane.color)}
      >
        <span className="min-w-0 flex-1 truncate font-medium" title={label}>
          {label}
        </span>
        <span data-slot="docblocks/board-count" className="text-sm tabular-nums">
          {lane.count}
        </span>
      </header>
      <ScrollArea
        data-slot="docblocks/board-scroll"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overscroll-contain p-1"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          if (scrollTop > 0 && scrollHeight - scrollTop - clientHeight < 48) more();
        }}
      >
        {page?.rows.map((row) => (
          <BoardCard
            key={row.id}
            context={actions.context}
            interactiveFace={interactiveFace}
            row={row}
            laneKey={lane.key}
            lanes={lanes}
            sorted={sorted}
            showMove={actions.showMove}
            canMove={actions.canMove}
            onOpen={() => actions.open(row)}
            onReveal={(target) => actions.reveal(row, target)}
            onMove={(target, placement) => actions.move(row, target, placement)}
          >
            <BoardCardFace row={row} {...display} />
          </BoardCard>
        ))}
        {page?.loading && <span role="status">{t("loading")}</span>}
        {page?.error && <span role="alert">{page.error}</span>}
        {page?.more && !page.loading && (
          <Button variant="ghost" size="sm" data-slot="docblocks/board-more" onClick={more}>
            {t(page.error ? "retry" : "more")}
          </Button>
        )}
      </ScrollArea>
      {actions.showAdd && (
        <Button
          disabled={!actions.canAdd}
          data-slot="docblocks/board-add"
          variant="outline"
          size="sm"
          onClick={() => actions.add(lane.key)}
        >
          {t("add")}
        </Button>
      )}
    </section>
  );
}

export { BoardLaneColumn };
