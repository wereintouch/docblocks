import { useTranslation } from "react-i18next";

import { useState } from "react";

import { linkHrefKindOf, normalizeHrefInput } from "docblocks-core";
import type { BlockId } from "docblocks-core";

import { resolveLinkHref } from "../../editing/link/resolve";
import { useEditorContext } from "../../editor-provider";
import { useBlock } from "../../hooks";
import { Button, Input, Popover, PopoverContent, PopoverTrigger, Textarea } from "../../shared/ui";
import { Bold, Link } from "../../shared/ui/icons";
import { labelOf, markNeedsChange, replaceLabelLinks } from "./label-links";

const MIN_SIZE = 8;
const MAX_SIZE = 512;
const DEFAULT_SIZE = 16;

function CanvasLabelControls({ id }: { id: BlockId }) {
  const { t } = useTranslation("canvas");
  const { doc, viewMode } = useEditorContext();
  const block = useBlock(id);
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState({ id, text: "" });
  const [range, setRange] = useState({ from: 0, to: 0 });
  const [href, setHref] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);
  if (block === undefined) return null;
  const text = labelOf(block);
  if (
    block.type !== "shape" &&
    block.type !== "connector" &&
    block.type !== "group" &&
    block.type !== "frame" &&
    block.type !== "canvas-text"
  )
    return null;

  const changeOpen = (next: boolean) => {
    if (next) {
      setSnapshot({ id, text: text ?? "" });
      setRange({ from: 0, to: 0 });
      setHref("");
      setInvalid(false);
    }
    setOpen(next);
  };
  const updateLink = (remove: boolean) => {
    if (viewMode || snapshot.id !== id || range.from >= range.to) return;
    const current = doc.getBlock(id);
    if (current === null || labelOf(current) !== snapshot.text || current.type !== block.type) return;
    let next: string | null = null;
    if (!remove) {
      const resolved = resolveLinkHref(normalizeHrefInput(href));
      if (resolved === null || linkHrefKindOf(resolved) === null) {
        setInvalid(true);
        return;
      }
      next = resolved;
    }
    if (current.type === "canvas-text") {
      if (!markNeedsChange(current, range.from, range.to, next)) return;
      doc.transact(() => {
        if (next === null) doc.unsetMark(id, range.from, range.to, "link");
        else doc.setMark(id, range.from, range.to, { type: "link", href: next });
      });
    } else if (
      current.type === "shape" ||
      current.type === "connector" ||
      current.type === "group" ||
      current.type === "frame"
    ) {
      const links = current.attrs?.textLinks ?? [];
      const matching = links.filter((link) => snapshot.text.slice(link.from, link.to) === link.text);
      const updated = replaceLabelLinks(matching, snapshot.text, range.from, range.to, next);
      if (JSON.stringify(links) === JSON.stringify(updated)) return;
      doc.transact(() => doc.updateBlock(id, { textLinks: updated }));
    }
    setOpen(false);
  };
  const commitSize = () => {
    const value = Number(sizeDraft);
    setSizeDraft(null);
    if (viewMode || sizeDraft === null || sizeDraft.trim() === "" || !Number.isFinite(value)) return;
    const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, value));
    const current = doc.getBlock(id);
    if (
      current === null ||
      (current.type !== "group" && current.type !== "frame") ||
      (current.attrs?.fontSize ?? DEFAULT_SIZE) === size
    )
      return;
    doc.transact(() => doc.updateBlock(id, { fontSize: size }));
  };
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        title={t("text.bold")}
        aria-label={t("text.bold")}
        aria-pressed={block.attrs?.bold ?? false}
        disabled={viewMode}
        onClick={() => {
          const current = doc.getBlock(id);
          if (current === null || current.type !== block.type) return;
          doc.transact(() => doc.updateBlock(id, { bold: !current.attrs?.bold }));
        }}
      >
        <Bold className="size-4" />
      </Button>
      {(block.type === "group" || block.type === "frame") && (
        <Input
          type="number"
          className="w-20"
          aria-label={t("text.fontSize")}
          min={MIN_SIZE}
          max={MAX_SIZE}
          value={sizeDraft ?? String(block.attrs?.fontSize ?? DEFAULT_SIZE)}
          disabled={viewMode}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => setSizeDraft(event.target.value)}
          onBlur={commitSize}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            title={t("text.link")}
            aria-label={t("text.link")}
            disabled={viewMode || !text}
          >
            <Link className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="grid gap-2">
          <p className="text-sm">{t("text.linkRange")}</p>
          <Textarea
            aria-label={t("text.linkRange")}
            readOnly
            value={snapshot.text}
            onSelect={(event) =>
              setRange({ from: event.currentTarget.selectionStart, to: event.currentTarget.selectionEnd })
            }
          />
          <Input
            aria-label={t("text.address")}
            placeholder={t("text.address")}
            value={href}
            aria-invalid={invalid || undefined}
            onChange={(event) => {
              setHref(event.target.value);
              setInvalid(false);
            }}
          />
          {invalid && <div role="alert">{t("text.invalidLink")}</div>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={range.to <= range.from || !href.trim()} onClick={() => updateLink(false)}>
              {t("text.apply")}
            </Button>
            <Button size="sm" variant="outline" disabled={range.to <= range.from} onClick={() => updateLink(true)}>
              {t("text.remove")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}

export { CanvasLabelControls };
