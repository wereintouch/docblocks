import { createContext } from "react";

/** A long page supplies the editing gutter separately from its text content. */
const RowOverlayContext = createContext(false);

export { RowOverlayContext };
