import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"

import { cn } from "@/lib/utils"

// Single source of truth for the switch's proportions, used everywhere in the app.
// Clean iOS-style pill proportions: 48x28 track with a 22px circular thumb inset 3px.
const TRACK_HEIGHT = 28; // px
const TRACK_WIDTH = 48;  // px
const THUMB_SIZE = 22;   // px
const THUMB_INSET = 3;   // px
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - THUMB_INSET * 2; // 20px

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, style, ...props }, ref) => (
  <SwitchPrimitives.Root
    data-small-target
    className={cn(
      "peer relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-none min-h-0 overflow-hidden transition-colors duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
      className
    )}
    style={{ height: TRACK_HEIGHT, width: TRACK_WIDTH, minHeight: TRACK_HEIGHT, ...style }}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className="pointer-events-none block rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.32),0_1px_1px_rgba(0,0,0,0.16)] ring-0 transition-transform duration-200 ease-out data-[state=checked]:translate-x-[var(--switch-thumb-on)] data-[state=unchecked]:translate-x-[var(--switch-thumb-off)]"
      style={
        {
          height: THUMB_SIZE,
          width: THUMB_SIZE,
          ["--switch-thumb-off" as string]: `${THUMB_INSET}px`,
          ["--switch-thumb-on" as string]: `${THUMB_INSET + THUMB_TRAVEL}px`,
        } as React.CSSProperties
      }
    />
  </SwitchPrimitives.Root>
))
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }