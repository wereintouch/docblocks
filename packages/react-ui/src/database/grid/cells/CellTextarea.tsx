import type { ComponentProps } from "react";

import { Textarea } from "../../../shared/ui/Textarea";

function CellTextarea(props: ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      data-slot="docblocks/database-cell-multiline"
      rows={6}
      className="
        resize-none scrollbar-thin [scrollbar-color:var(--border)_transparent] overflow-y-auto border-border
        bg-transparent px-2.75 py-1.75 shadow-none select-text
        focus-visible:ring-0
        md:text-base
      "
      {...props}
    />
  );
}

export { CellTextarea };
