import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-blue-200/70 bg-blue-50 text-blue-700 hover:bg-blue-100/70",
        secondary:
          "border-slate-200/80 bg-slate-100 text-slate-700 hover:bg-slate-200/70",
        destructive:
          "border-rose-200/80 bg-rose-50 text-rose-700 hover:bg-rose-100/70",
        success:
          "border-emerald-200/80 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70",
        warning:
          "border-amber-200/80 bg-amber-50 text-amber-700 hover:bg-amber-100/70",
        outline: "border-[#E5E7EB] bg-white text-slate-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

const Badge = React.forwardRef<HTMLDivElement, BadgeProps>(
  ({ className, variant, ...props }, ref) => {
    return (
      <div ref={ref} className={cn(badgeVariants({ variant }), className)} {...props} />
    )
  }
)
Badge.displayName = "Badge"

export { Badge, badgeVariants }
