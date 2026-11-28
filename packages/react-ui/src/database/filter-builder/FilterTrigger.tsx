/**
 * The filter row's control trigger: the compact field's button — the column /
 * the operator / the value pickers share one frame (the standard form-field's
 * look over the popover's background) and one truncating label (a long
 * column's name / an option's label stands clipped, never a row overflow).
 */
import * as React from "react";

import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";
import { FILTER_CONTROL_FRAME } from "./constants";

function FilterTrigger({ className, children, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button type="button" variant="outline" size="sm" className={cn(FILTER_CONTROL_FRAME, className)} {...props}>
      <span className="min-w-0 truncate">{children}</span>
    </Button>
  );
}

export { FilterTrigger };
