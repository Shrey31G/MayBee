"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Segmented choices (YES or NO, buy or sell): 44px targets; the pressed one
// takes the ink fill so the choice reads at a glance.
const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-md text-base font-medium whitespace-nowrap transition-[color,background-color,border-color] duration-[120ms] ease-ui hover:duration-150 outline-none hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-50 data-[pressed]:bg-foreground data-[pressed]:text-background [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-foreground/25 bg-transparent",
      },
      size: {
        default: "h-11 min-w-11 px-4",
        sm: "h-9 min-w-9 px-3 text-sm",
        lg: "h-12 min-w-12 px-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
