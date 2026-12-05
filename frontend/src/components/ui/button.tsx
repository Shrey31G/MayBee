import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// One button pair for the whole app: a filled primary (the one main action in
// a view) and an outline secondary. 44px tall, 16px label. On hover the fill
// steps 14% toward the ink and the box steps up 1px (fine pointers only); a
// press sinks it 1px and scales .985. Focus is the global 2px ring.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-transparent font-medium whitespace-nowrap select-none transition-[color,background-color,border-color,transform] duration-[120ms] ease-ui hover:duration-150 active:duration-[90ms] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-px active:translate-y-px active:scale-[.985] motion-reduce:transform-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_14%)]",
        outline:
          "border-foreground/25 bg-transparent text-foreground hover:border-foreground/45 hover:bg-foreground/5",
        ghost: "text-foreground hover:bg-foreground/5",
        link: "h-auto px-0 text-foreground underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-11 px-6 text-base",
        sm: "h-9 px-4 text-sm",
        lg: "h-12 px-7 text-base",
        icon: "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
