// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { cellKeyOf } from "../src/database/grid/cell-text";
import { useGridRangeMenu } from "../src/database/grid/use-grid-range-menu";
import type { UseDatabaseTable } from "../src/database/use-database-table";

const selected = new Set([cellKeyOf("a\u0000b", "c"), cellKeyOf("a", "b\u0000c")]);

function Menu({ removeRows }: { removeRows: ReturnType<typeof vi.fn> }) {
  const menu = useGridRangeMenu({
    selectedCells: selected,
    data: { removeRows } as unknown as UseDatabaseTable,
    columns: [],
    readOnly: false,
  });
  return (
    <div onContextMenu={menu.onTableContextMenu}>
      <div data-slot="docblocks/database-cell" data-key={cellKeyOf("a\u0000b", "c")} />
      {menu.anchor && <button onClick={menu.deleteRows}>Delete</button>}
    </div>
  );
}

afterEach(cleanup);

it("opens the selected cell menu and deletes exact row identities containing null characters", async () => {
  const removeRows = vi.fn().mockResolvedValue(undefined);
  const view = render(<Menu removeRows={removeRows} />);
  fireEvent.contextMenu(view.container.querySelector("[data-key]")!, { buttons: 0 });
  await waitFor(() => expect(view.queryByText("Delete")).not.toBeNull());
  fireEvent.click(view.getByText("Delete"));
  expect(removeRows).toHaveBeenCalledWith(["a\u0000b", "a"]);
});
