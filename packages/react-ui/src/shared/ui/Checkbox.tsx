import * as CheckboxPrimitive from "@radix-ui/react-checkbox";

import * as React from "react";

import { cn } from "./cn";
import { Check } from "./icons";

const checkboxStyle = `
  peer size-4 shrink-0 rounded border border-input shadow-xs transition-shadow outline-none
  focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50
  disabled:cursor-not-allowed disabled:opacity-50
  aria-invalid:border-destructive aria-invalid:ring-destructive/20
  data-[state=checked]:border-primary data-[state=checked]:bg-primary
  data-[state=checked]:text-primary-foreground
  dark:bg-input/30
  dark:aria-invalid:ring-destructive/40
  dark:data-[state=checked]:bg-primary
`;

/** A visual value inside another control must not create a nested button. */
function CheckboxMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      data-slot="checkbox"
      data-state={checked ? "checked" : "unchecked"}
      className={cn(checkboxStyle, "inline-flex items-center justify-center")}
    >
      {checked && <Check className="size-3.5" />}
    </span>
  );
}

function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root data-slot="checkbox" className={cn(checkboxStyle, className)} {...props}>
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="flex items-center justify-center text-current transition-none"
      >
        <Check className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox, CheckboxMark };
