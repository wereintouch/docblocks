import { useTranslation } from "react-i18next";

import { useState } from "react";

import { BareSelect, Button, Input } from "../../shared/ui";
import type { DatabaseTableGrants } from "../bridge";
import type { useNamedViews } from "./use-named-views";

type NamedViewBarProps = {
  controller: ReturnType<typeof useNamedViews>;
  grants: DatabaseTableGrants;
};

function NamedViewBar({ controller, grants }: NamedViewBarProps) {
  const { t } = useTranslation("databaseViews");
  const [pending, setPending] = useState<string>();
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const { draft, list, dirty, conflict, busy } = controller;
  const error = controller.error === "" ? t("failed") : controller.error;
  const canSave = grants.read && (draft?.scope === "common" ? grants.saveCommonView : grants.managePersonalViews);
  const canCopy = grants.read && grants.managePersonalViews;

  function switchTo(id: string) {
    if (!draft || id === draft.id) return;
    if (dirty || conflict) setPending(id);
    else void controller.select(id);
  }
  async function saveAndSwitch() {
    if (pending && (await controller.save())) {
      await controller.select(pending);
      setPending(undefined);
    }
  }
  function discardAndSwitch() {
    if (!pending) return;
    controller.discard();
    void controller.select(pending);
    setPending(undefined);
  }
  async function copy() {
    const name = copyName.trim();
    if (!name || !(await controller.copy(name))) return;
    setCopying(false);
    if (pending) {
      await controller.select(pending);
      setPending(undefined);
    }
  }
  async function remove() {
    if (await controller.remove()) setDeleting(false);
  }

  if (!list || !draft)
    return (
      <div data-slot="docblocks/database-view-loading" role="status">
        {error ?? t("loading")}
        {error && (
          <Button size="sm" variant="outline" onClick={controller.reload}>
            {t("reload")}
          </Button>
        )}
      </div>
    );
  return (
    <div data-slot="docblocks/database-view-bar" className="flex flex-wrap items-center gap-2">
      <BareSelect
        data-slot="docblocks/database-view-select"
        aria-label={t("view")}
        value={draft.id}
        disabled={busy || !grants.read}
        onChange={(event) => switchTo(event.target.value)}
      >
        <optgroup label={t("common")}>
          <option value={list.common.id}>{list.common.name}</option>
        </optgroup>
        {list.personal.length > 0 && (
          <optgroup label={t("personal")}>
            {list.personal.map((view) => (
              <option key={view.id} value={view.id}>
                {view.name}
              </option>
            ))}
          </optgroup>
        )}
      </BareSelect>
      {dirty && (
        <span data-slot="docblocks/database-view-dirty" role="status">
          {t("dirty")}
        </span>
      )}
      {canSave && (
        <Input
          data-slot="docblocks/database-view-name"
          size="sm"
          className="w-36"
          aria-label={t("name")}
          value={draft.name}
          disabled={busy}
          onChange={(event) => controller.rename(event.target.value)}
        />
      )}
      {canSave && (
        <Button
          data-slot="docblocks/database-view-save"
          size="sm"
          variant="outline"
          disabled={busy || !dirty || conflict || !draft.name.trim()}
          onClick={() => void controller.save()}
        >
          {t("save")}
        </Button>
      )}
      {canCopy && (
        <Button
          data-slot="docblocks/database-view-copy"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setCopyName(draft.name);
            setCopying(true);
          }}
        >
          {t("saveAs")}
        </Button>
      )}
      {draft.scope === "personal" && canCopy && (
        <Button
          data-slot="docblocks/database-view-delete"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => setDeleting(true)}
        >
          {t("delete")}
        </Button>
      )}
      {error && (
        <span data-slot="docblocks/database-view-error" role="alert">
          {error}
        </span>
      )}
      {conflict && (
        <div data-slot="docblocks/database-view-conflict" role="alert">
          {t("conflict")}{" "}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              controller.reload();
              setPending(undefined);
            }}
          >
            {t("reload")}
          </Button>
        </div>
      )}
      {pending && (
        <div data-slot="docblocks/database-view-switch" role="group" aria-label={t("switchPrompt")}>
          <span>{t("switchPrompt")}</span>{" "}
          {canSave && !conflict && (
            <Button size="sm" disabled={busy || !draft.name.trim()} onClick={() => void saveAndSwitch()}>
              {t("saveSwitch")}
            </Button>
          )}{" "}
          <Button size="sm" variant="outline" disabled={busy} onClick={discardAndSwitch}>
            {t("discardSwitch")}
          </Button>{" "}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setPending(undefined)}>
            {t("stay")}
          </Button>
        </div>
      )}
      {copying && canCopy && (
        <form
          data-slot="docblocks/database-view-copy-form"
          onSubmit={(event) => {
            event.preventDefault();
            void copy();
          }}
        >
          <Input
            size="sm"
            aria-label={t("copyName")}
            value={copyName}
            disabled={busy}
            onChange={(event) => setCopyName(event.target.value)}
          />
          <Button size="sm" type="submit" disabled={busy || !copyName.trim()}>
            {t("createCopy")}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setCopying(false)}>
            {t("cancel")}
          </Button>
        </form>
      )}
      {deleting && canCopy && draft.scope === "personal" && (
        <div data-slot="docblocks/database-view-delete-confirm" role="group" aria-label={t("deletePrompt")}>
          <span>{t("deletePrompt")}</span>{" "}
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
            {t("confirmDelete")}
          </Button>{" "}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDeleting(false)}>
            {t("cancel")}
          </Button>
        </div>
      )}
    </div>
  );
}

export { NamedViewBar };
export type { NamedViewBarProps };
