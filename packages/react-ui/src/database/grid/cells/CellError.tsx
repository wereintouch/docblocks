import { TriangleAlert } from "../../../shared/ui/icons";

function CellError({ text, announce }: { text: string; announce?: boolean }) {
  return (
    <span
      data-slot="docblocks/database-cell-error"
      role={announce ? "alert" : undefined}
      title={text}
      className="
        flex h-full w-full items-center gap-1 overflow-hidden px-2 py-1 text-xs whitespace-nowrap text-muted-foreground
      "
    >
      <TriangleAlert aria-hidden className="size-3 shrink-0" />
      {text}
    </span>
  );
}

export { CellError };
