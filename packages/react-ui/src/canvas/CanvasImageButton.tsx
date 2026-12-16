import { useTranslation } from "react-i18next";

import { useRef } from "react";

import { Button, Input } from "../shared/ui";
import { Image } from "../shared/ui/icons";
import { useCanvasImage } from "./use-canvas-image";
import type { CanvasViewportState } from "./viewport";

function CanvasImageButton({ viewport }: { viewport: CanvasViewportState }) {
  const { t } = useTranslation("canvas");
  const inputRef = useRef<HTMLInputElement>(null);
  const { onChange, failed, busy } = useCanvasImage(viewport);
  const open = () => inputRef.current?.click();
  return (
    <span className="flex items-center">
      <Button
        variant="ghost"
        size="xl"
        title={t("dock.image")}
        aria-label={t("dock.image")}
        data-tool="image"
        disabled={busy}
        aria-busy={busy}
        onClick={open}
      >
        <Image className="size-6" />
      </Button>
      <Input
        ref={inputRef}
        type="file"
        aria-label={t("dock.image")}
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={onChange}
      />
      {failed && <span role="alert">{t("dock.imageFailed")}</span>}
    </span>
  );
}

export { CanvasImageButton };
