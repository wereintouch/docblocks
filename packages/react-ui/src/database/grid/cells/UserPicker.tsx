import { useTranslation } from "react-i18next";

import { useContext, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent, MouseEvent } from "react";

import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Input";
import { cn } from "../../../shared/ui/cn";
import { GridMentionContext } from "../mention-context";
import { useUserSearch } from "./use-user-search";

interface UserPickerProps {
  value: string | null;
  onChange: (id: string | null) => void;
  onCancel?: () => void;
}

function keepSearchFocus(event: MouseEvent) {
  event.preventDefault();
}

function UserPicker({ value, onChange, onCancel }: UserPickerProps) {
  const { t } = useTranslation("database");
  const provider = useContext(GridMentionContext);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const search = query.trim().replace(/^@/, "").trimStart();
  const result = useUserSearch(provider, search);
  const count = result?.length ?? 0;
  const activeId = active >= 0 && active < count ? `${listId}-${active}` : undefined;

  useLayoutEffect(() => {
    if (activeId !== undefined) {
      const option = listRef.current?.children.item(active);
      option?.scrollIntoView?.({ block: "nearest" });
    }
  }, [active, activeId]);

  function onQueryChange(event: ChangeEvent<HTMLInputElement>) {
    setQuery(event.currentTarget.value);
    setActive(-1);
  }
  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowDown": {
        event.preventDefault();
        if (count === 0) return;
        const last = count - 1;
        setActive((index) => (event.key === "ArrowUp" ? (index <= 0 ? last : index - 1) : (index + 1) % count));
        break;
      }
      case "Enter": {
        event.preventDefault();
        const entry = result?.[activeId === undefined ? 0 : active];
        if (entry !== undefined) onChange(entry.id);
        break;
      }
      case "Escape":
        if (onCancel !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
        break;
    }
  }
  function clear() {
    onChange(null);
  }
  const pick = (id: string) => () => onChange(id);

  let status: string | undefined;
  if (provider === undefined) status = t("special.userUnavailable");
  else if (result === undefined) status = t("special.userLoading");
  else if (result === null) status = t("special.userError");
  else if (count === 0) status = search === "" ? t("special.userHint") : t("special.userEmpty");

  const searchLabel = t("special.userSearch");
  return (
    <div data-slot="docblocks/database-user-picker" className="flex min-w-0 flex-col gap-1">
      <Input
        size="sm"
        type="search"
        role="combobox"
        aria-label={searchLabel}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={count > 0}
        aria-activedescendant={activeId}
        placeholder={searchLabel}
        disabled={provider === undefined}
        autoFocus
        value={query}
        onChange={onQueryChange}
        onKeyDown={onSearchKeyDown}
      />
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label={searchLabel}
        hidden={count === 0}
        className="max-h-48 overflow-y-auto"
      >
        {result?.map(({ id, label }, index) => (
          <div
            key={id}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={id === value}
            className={cn(
              "cursor-pointer truncate rounded-sm px-2 py-1 hover:bg-accent",
              index === active && "bg-accent text-accent-foreground"
            )}
            onMouseDown={keepSearchFocus}
            onClick={pick(id)}
          >
            {`@${label || id}`}
          </div>
        ))}
      </div>
      {status !== undefined && (
        <p role={result === null ? "alert" : "status"} className="px-2 py-1 text-xs text-muted-foreground">
          {status}
        </p>
      )}
      {value !== null && (
        <Button size="sm" variant="ghost" onClick={clear}>
          {t("special.userClear")}
        </Button>
      )}
    </div>
  );
}

export { UserPicker };
export type { UserPickerProps };
