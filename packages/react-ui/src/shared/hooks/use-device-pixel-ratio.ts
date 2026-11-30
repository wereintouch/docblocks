/**
 * The display's device pixel ratio (the canvas world's raster-grid snap's
 * input): the value changes over a browser zoom, a monitor move, or an OS
 * scale change — each re-reads it on the window's resize (the ratio itself
 * never triggers a layout, so the read stands the render's own).
 */
import { useEffect, useState } from "react";

const FALLBACK_RATIO = 1;

function readDevicePixelRatio(): number {
  if (typeof window === "undefined") return FALLBACK_RATIO;
  return window.devicePixelRatio > 0 ? window.devicePixelRatio : FALLBACK_RATIO;
}

function useDevicePixelRatio(): number {
  const [ratio, setRatio] = useState(readDevicePixelRatio);
  useEffect(() => {
    const read = () => setRatio(readDevicePixelRatio());
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return ratio;
}

export { useDevicePixelRatio };
