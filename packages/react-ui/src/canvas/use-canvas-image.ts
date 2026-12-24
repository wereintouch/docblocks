import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";

import { useEditorContext } from "../editor-provider";
import { imageDimensions, insertCanvasImage } from "./canvas-image";
import type { CanvasViewportState } from "./viewport";
import { useCanvasViewportStore } from "./viewport/viewport-store";

function useCanvasImage(viewport: CanvasViewportState) {
  const { doc, blobStore, viewMode } = useEditorContext();
  const viewportStore = useCanvasViewportStore();
  const current = useRef({ doc, blobStore, viewMode, viewport });
  current.current = { doc, blobStore, viewMode, viewport };
  const mounted = useRef(false);
  const sequence = useRef(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current += 1;
    };
  }, []);

  const onChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || current.current.viewMode) return;
    const version = ++sequence.current;
    const initial = current.current;
    const valid = () =>
      mounted.current &&
      sequence.current === version &&
      !current.current.viewMode &&
      current.current.doc === initial.doc &&
      current.current.blobStore === initial.blobStore;
    setFailed(false);
    setBusy(true);
    try {
      const size = await imageDimensions(file);
      if (!valid()) return;
      const src = await initial.blobStore.upload(file);
      if (!valid()) return;
      const { zoom, pan } = viewportStore.getState();
      insertCanvasImage(initial.doc, src, size, { ...current.current.viewport, zoom, pan });
    } catch {
      if (valid()) setFailed(true);
    } finally {
      if (mounted.current && sequence.current === version) setBusy(false);
    }
  };
  return { onChange, failed, busy };
}

export { useCanvasImage };
