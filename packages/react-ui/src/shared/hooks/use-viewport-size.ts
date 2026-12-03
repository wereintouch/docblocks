/**
 * The viewport size's hook: the window's inner size over the resize's
 * subscription (the fullscreen media's contain fit). The initial value
 * stands the window's own size; an environment without the window (SSR)
 * stands zero, and the caller's fit falls back to the content's 1:1.
 */
import { useEffect, useState } from "react";

interface ViewportSize {
  width: number;
  height: number;
}

function readViewportSize(): ViewportSize {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  return { width: window.innerWidth, height: window.innerHeight };
}

function useViewportSize(): ViewportSize {
  const [size, setSize] = useState<ViewportSize>(readViewportSize);
  useEffect(() => {
    const onResize = (): void => {
      const next = readViewportSize();
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

export { useViewportSize };
export type { ViewportSize };
