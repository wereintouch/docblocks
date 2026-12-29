import { createContext } from "react";

import type { MentionProvider } from "../../editor-provider";

const GridMentionContext = createContext<MentionProvider | undefined>(undefined);

export { GridMentionContext };
