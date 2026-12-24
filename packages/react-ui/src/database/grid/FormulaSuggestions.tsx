import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";

import { Textarea } from "../../shared/ui/Textarea";
import type { FormulaRegistry } from "../bridge";
import { formatFormulaText } from "../formula";
import type { FormulaParserField } from "../formula";
import { createFormulaScanner } from "../formula/tokenize-formula-text";
import { formulaCaretPosition } from "./formula-caret-position";

interface Suggestion {
  label: string;
  value: string;
  kind: "field" | "function";
}

// Scan from the beginning so a closing backtick cannot start a second field across a comma.
function completionToken(before: string) {
  const scan = createFormulaScanner(before);
  let token = scan();
  while (token.kind !== "end" && token.kind !== "syntax") {
    const next = scan();
    if (next.kind === "end") break;
    token = next;
  }
  const raw = before.slice(token.position);
  if (/^(?:\d+|true|false|null)$/u.test(raw)) return undefined;
  if (!/^(?:@"(?:\\.|[^"\\])*|`(?:``|[^`])*|[\p{L}\p{N}_]+)$/u.test(raw)) return undefined;
  return { raw, index: token.position };
}

function FormulaSuggestions({
  text,
  setText,
  fields,
  registry,
  disabled,
  inputId,
}: {
  text: string;
  setText: (text: string) => void;
  fields: FormulaParserField[];
  registry?: FormulaRegistry;
  inputId: string;
  disabled: boolean;
}) {
  const { t } = useTranslation("database");
  const id = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0, above: false });
  const [caret, setCaret] = useState<number>();
  const [selected, setSelected] = useState(0);
  const match = caret === undefined ? undefined : completionToken(text.slice(0, caret));
  const query = match?.raw
    .replace(/^@"|^`/, "")
    .replaceAll("``", "`")
    .toLocaleLowerCase();
  const candidates: Suggestion[] = [
    ...fields.map((field) => ({
      label: `${field.name} (${field.columnId})`,
      value: formatFormulaText({ kind: "field", columnId: field.columnId }, fields),
      kind: "field" as const,
    })),
    ...(registry?.functions.map(({ id: fn }) => ({ label: `${fn}()`, value: `${fn}()`, kind: "function" as const })) ??
      []),
  ];
  const options =
    query === undefined ? [] : candidates.filter(({ label }) => label.toLocaleLowerCase().includes(query));
  const visible = !disabled && !!registry && !!match && options.length > 0;
  const active = Math.min(selected, options.length - 1);
  useLayoutEffect(() => {
    if (!visible || caret === undefined) return;
    const update = () => {
      const input = inputRef.current;
      if (!input) return;
      const point = formulaCaretPosition(input, caret);
      setPosition({
        left: Math.max(8, Math.min(point.x, window.innerWidth - 288)),
        top: point.y + point.lineHeight + 4,
        above: point.y + point.lineHeight + 152 > window.innerHeight && point.y > 152,
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [caret, text, visible]);
  useLayoutEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active, visible]);
  const insertion = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const position = insertion.current;
    if (position === undefined) return;
    insertion.current = undefined;
    inputRef.current?.focus();
    inputRef.current?.setSelectionRange(position, position);
  }, [text, caret]);
  const insert = (option: Suggestion) => {
    if (!match || caret === undefined) return;
    const suffix = text.slice(caret);
    const tailPattern = match.raw.startsWith('@"')
      ? /^(?:\\.|[^"\\])*"/
      : match.raw.startsWith("`")
        ? /^(?:``|[^`])*`/
        : /^[\p{L}\p{N}_]*/u;
    const end = caret + (tailPattern.exec(suffix)?.[0].length ?? 0);
    const value =
      option.value.endsWith("()") && text.slice(end).startsWith("(") ? option.value.slice(0, -2) : option.value;
    const next = text.slice(0, match.index) + value + text.slice(end);
    setText(next);
    setCaret(undefined);
    insertion.current =
      match.index +
      value.length -
      (value.endsWith("()") ? 1 : 0) +
      (option.kind === "function" && !value.endsWith("()") ? 1 : 0);
  };
  const sync = () => {
    // React can dispatch select on the same keydown that navigates the list.
    const next = inputRef.current?.selectionStart;
    if (next === caret) return;
    setCaret(next);
    setSelected(0);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!visible) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((active + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if (
      event.key === "Enter" ||
      event.key === "Tab" ||
      (event.key === "(" && options[active]?.kind === "function" && options[active]?.value === `${query}()`)
    ) {
      event.preventDefault();
      insert(options[active]!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setCaret(undefined);
    }
  };
  return (
    <>
      <Textarea
        ref={inputRef}
        id={inputId}
        data-slot="docblocks/database-formula-expression"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart);
          setSelected(0);
        }}
        onSelect={sync}
        onBlur={() => setCaret(undefined)}
        onKeyDown={onKeyDown}
        aria-autocomplete="list"
        aria-controls={visible ? id : undefined}
        aria-activedescendant={visible ? `${id}-${active}` : undefined}
        placeholder={t("formula.expressionPlaceholder")}
        rows={4}
        spellCheck={false}
        readOnly={disabled}
        className="resize-y font-mono"
      />
      {visible &&
        createPortal(
          <div
            ref={listRef}
            id={id}
            role="listbox"
            aria-label={t("formula.suggestions")}
            className="
              fixed z-50 max-h-36 w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border bg-popover text-xs
              text-popover-foreground shadow-md
            "
            style={{
              left: position.left,
              top: position.top,
              transform: position.above ? "translateY(calc(-100% - 1.5rem))" : undefined,
            }}
          >
            {options.map((option, index) => (
              <div
                id={`${id}-${index}`}
                key={`${option.label}-${option.value}`}
                role="option"
                aria-selected={index === active}
                className="
                  flex cursor-pointer items-start justify-between gap-2 px-2 py-1 break-all
                  aria-selected:bg-accent
                "
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(option)}
              >
                <span>{option.label}</span>
                <span className="shrink-0 text-muted-foreground">
                  {t(option.kind === "field" ? "formula.fieldKind" : "formula.functionKind")}
                </span>
              </div>
            ))}
          </div>,
          inputRef.current?.closest("dialog") ?? document.body
        )}
    </>
  );
}

export { FormulaSuggestions };
