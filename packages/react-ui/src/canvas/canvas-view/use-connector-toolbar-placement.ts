import { useLayoutEffect, useRef, useState } from "react";

import type { ToolbarSize } from "./toolbar-placement";

const EMPTY_SIZE = { width: 0, height: 0 };

function useConnectorToolbarPlacement() {
  const ref = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<{ toolbar: ToolbarSize; viewport: ToolbarSize }>({
    toolbar: EMPTY_SIZE,
    viewport: EMPTY_SIZE,
  });
  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const measure = () => {
      const toolbar = { width: element.offsetWidth, height: element.offsetHeight };
      const viewport = { width: parent.clientWidth, height: parent.clientHeight };
      setSizes((prev) =>
        prev.toolbar.width === toolbar.width &&
        prev.toolbar.height === toolbar.height &&
        prev.viewport.width === viewport.width &&
        prev.viewport.height === viewport.height
          ? prev
          : { toolbar, viewport }
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  return { ref, ...sizes };
}

export { useConnectorToolbarPlacement };
