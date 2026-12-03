/** The picker's first load's stand: the skeleton rows over the ref tables'
 *  data (the options / the rows land later — the list never shows the raw
 *  row ids). */
import { Skeleton } from "../../../shared/ui/Skeleton";

/** The skeleton rows' count (the list's height's stand). */
const PICKER_SKELETON_ROWS = 3;

function PickerSkeleton() {
  return (
    <div data-slot="docblocks/database-picker-loading" className="flex flex-col gap-1 p-1">
      {Array.from({ length: PICKER_SKELETON_ROWS }, (_, index) => (
        <Skeleton key={index} className="h-6 w-full rounded-lg" />
      ))}
    </div>
  );
}

export { PickerSkeleton };
