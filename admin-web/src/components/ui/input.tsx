import * as React from "react"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  const isCheckbox = type === "checkbox";

  return (
    <input
      type={type}
      data-slot={isCheckbox ? "checkbox" : "input"}
      className={cn(
        isCheckbox
          ? "size-5 shrink-0 cursor-pointer accent-primary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
          : "h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base outline-none transition-[border-color,box-shadow] duration-[120ms] file:me-3 file:inline-flex file:h-8 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:text-sm file:font-medium file:text-secondary-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-input disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Input }
