import { useTranslation } from "react-i18next";

import { useState } from "react";

import { Button } from "../../shared/ui";
import type { BoardLane, BoardViewPreferences, BridgeColumn } from "../bridge";
import type { RefTableDataMap } from "../grid/use-ref-tables";
import { BoardCard } from "./BoardCard";
import { BoardCardFace, BoardRowDialog } from "./BoardCardFace";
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

function BoardLaneColumn({ lane, lanes, sorted, result, actions, columns, preferences, refs }: LaneProps) {
  const { t } = useTranslation("databaseBoard");
  const [selected, setSelected] = useState<string>();
  const page = result.lanes.get(lane.key);
  const details = page?.rows.find((row) => row.id === selected);
  const label = lane.key === null ? t("unassigned") : lane.label;
  const more = () => result.loadMore(lane.key);
  const display = { columns, preferences, refs };
  return (
    <section
      aria-label={label}
      data-slot="docblocks/board-lane"
      data-lane-key={JSON.stringify(lane.key)}
      className="flex min-h-0 w-64 shrink-0 flex-col gap-2 rounded-lg bg-muted/50 p-2"
    >
      <header className="flex items-center gap-2">
        {lane.color && <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: lane.color }} />}
        <span className="min-w-0 flex-1 truncate font-medium" title={label}>
          {label}
        </span>
        <span data-slot="docblocks/board-count" className="text-sm text-muted-foreground tabular-nums">
          {lane.count}
        </span>
      </header>
      <div
        data-slot="docblocks/board-scroll"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-1"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          if (scrollTop > 0 && scrollHeight - scrollTop - clientHeight < 48) more();
        }}
      >
        {page?.rows.map((row) => (
          <BoardCard
            key={row.id}
            context={actions.context}
            row={row}
            laneKey={lane.key}
            lanes={lanes}
            sorted={sorted}
            canMove={actions.canMove}
            onOpen={() => setSelected(row.id)}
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
      </div>
      {actions.canAdd && (
        <Button data-slot="docblocks/board-add" variant="outline" size="sm" onClick={() => actions.add(lane.key)}>
          {t("add")}
        </Button>
      )}
      {details && <BoardRowDialog {...display} row={details} onClose={() => setSelected(undefined)} />}
    </section>
  );
}

export { BoardLaneColumn };
