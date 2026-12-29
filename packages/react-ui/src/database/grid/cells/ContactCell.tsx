import type { ChangeEvent, KeyboardEvent, MouseEvent } from "react";

import { Button } from "../../../shared/ui/Button";
import { Input } from "../../../shared/ui/Input";
import { Link } from "../../../shared/ui/icons";
import { CELL_INPUT } from "../constants";
import { CellDisplay } from "./CellDisplay";
import { contactHref } from "./contact-value";
import type { ContactKind } from "./contact-value";

function stopLinkDoubleClick(event: MouseEvent<HTMLAnchorElement>) {
  event.stopPropagation();
}

function ContactCell({
  kind,
  label,
  value,
  lines,
  editing,
  draft,
  onDraftChange,
  onEnd,
  onCancel,
}: {
  kind: ContactKind;
  label: string;
  value: string;
  lines: number | "all";
  editing: boolean;
  draft: string;
  onDraftChange: (draft: string) => void;
  onEnd: () => void;
  onCancel: () => void;
}) {
  function onChange(event: ChangeEvent<HTMLInputElement>) {
    onDraftChange(event.currentTarget.value);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") onCancel();
    else onEnd();
  }

  if (editing) {
    return (
      <Input
        size="sm"
        type="text"
        inputMode={kind === "phone" ? "tel" : kind}
        aria-label={label}
        autoFocus
        data-slot="docblocks/database-cell-input"
        className={CELL_INPUT}
        value={draft}
        onChange={onChange}
        onBlur={onEnd}
        onKeyDown={onKeyDown}
      />
    );
  }
  const href = contactHref(kind, value);
  const webLink = kind === "url";
  // The text remains a grid selection and edit target; the adjacent link owns navigation.
  return (
    <>
      <CellDisplay text={value} lines={lines} />
      {href !== undefined && (
        <Button asChild size="icon" variant="ghost" className="size-6">
          <a
            href={href}
            aria-label={value}
            title={value}
            target={webLink ? "_blank" : undefined}
            rel={webLink ? "noopener noreferrer" : undefined}
            onDoubleClick={stopLinkDoubleClick}
          >
            <Link aria-hidden="true" />
          </a>
        </Button>
      )}
    </>
  );
}

export { ContactCell };
