import { useTranslation } from "react-i18next";

import type { BlockId } from "docblocks-core";

import { useBlock } from "../hooks";
import { Button } from "../shared/ui";
import { Type } from "../shared/ui/icons";
import { CanvasLabelControls } from "./label-controls";

function ConnectorLabelActions({ id, onEdit }: { id: BlockId; onEdit?: () => void }) {
  const { t } = useTranslation("canvas");
  const block = useBlock(id);
  if (block?.type !== "connector") return null;
  return (
    <>
      {onEdit && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("connector.labelEdit")}
          title={t("connector.labelEdit")}
          onClick={onEdit}
        >
          <Type className="size-4" />
        </Button>
      )}
      {block.attrs?.label && <CanvasLabelControls id={id} />}
    </>
  );
}

export { ConnectorLabelActions };
