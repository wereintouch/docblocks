// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useState } from "react";

import type { BridgeColumn } from "../src/database/bridge";
import { HeaderCell } from "../src/database/grid/HeaderCell";
import { DocblocksI18nProvider } from "../src/i18n";

type ColumnType = Pick<BridgeColumn, "type" | "refKind" | "refMany">;

const noop = () => undefined;

function TestHeader({ columnType }: { columnType: ColumnType }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <HeaderCell
      column={{ id: "field", name: "Field", ...columnType }}
      colIndex={0}
      first
      resizing={false}
      dragDx={0}
      dragShifted={false}
      menuOpen={menuOpen}
      onMenuChange={setMenuOpen}
      onRename={noop}
      onPinToggle={noop}
      onHide={noop}
      onShow={noop}
      onDelete={noop}
      hidden={false}
      onPointerDown={noop}
      onPointerMove={noop}
      onPointerUp={noop}
      onResizePointerDown={noop}
      onResizePointerMove={noop}
      onResizePointerUp={noop}
      onResizePointerCancel={noop}
    />
  );
}

const LABEL_CASES = [
  [{ type: "text" }, "Text", "Текст"],
  [{ type: "integer" }, "Integer", "Целое"],
  [{ type: "numeric" }, "Decimal", "Дробное"],
  [{ type: "boolean" }, "Checkbox", "Флажок"],
  [{ type: "date" }, "Date", "Дата"],
  [{ type: "timestamptz" }, "Date & time", "Дата и время"],
  [{ type: "text", refKind: "enum", refMany: false }, "Enum", "Перечисление"],
  [{ type: "text", refKind: "enum", refMany: true }, "Multi-enum", "Множественное перечисление"],
  [{ type: "text", refKind: "row" }, "Row link", "Ссылка на строку"],
  [{ type: "text", refKind: "row", refMany: true }, "Row links", "Ссылки на строки"],
  [{ type: "user" }, "User", "Пользователь"],
  [{ type: "rating" }, "Rating", "Рейтинг"],
  [{ type: "url" }, "URL", "URL"],
  [{ type: "email" }, "Email", "Электронная почта"],
  [{ type: "phone" }, "Phone", "Телефон"],
  [{ type: "integer", refKind: "enum" }, "Enum", "Перечисление"],
  [{ type: "uuid", refKind: "row", refMany: true }, "Row links", "Ссылки на строки"],
  [{ type: "uuid" }, "uuid", "uuid"],
] satisfies [ColumnType, string, string][];

afterEach(cleanup);

describe.each(["en", "ru"] as const)("column type labels in %s", (locale) => {
  it.each(LABEL_CASES)("shows the menu label for %j", async (columnType, en, ru) => {
    render(
      <DocblocksI18nProvider locale={locale}>
        <TestHeader columnType={columnType} />
      </DocblocksI18nProvider>
    );
    fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
    const menu = await screen.findByRole("menu");
    const typeLabel = menu.querySelector('[data-slot="docblocks/database-column-type"]');
    expect(typeLabel?.textContent).toBe(locale === "ru" ? ru : en);
  });
});
