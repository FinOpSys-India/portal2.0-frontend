"use client";

import * as React from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * A label on hover, for something the screen shows without room to say it.
 *
 * WHAT IT IS FOR: an avatar circle carrying two initials, a chip whose company
 * name is wider than its column, a `+3` standing in for three people. Each of
 * those is a shorthand, and the long form was reachable only by opening the
 * row — or not at all.
 *
 * CARRIES ITS OWN PROVIDER. Radix throws when a tooltip has none above it, and
 * these render inside tables that are Server Components as well as on screens
 * outside the portal shell (the workspace picker, the auth screens), so
 * depending on the shell's provider would be a crash waiting for the first
 * table that moves. Nested providers are fine — the shell keeps its own for the
 * sidebar.
 *
 * INSIDE A DATA TABLE ROW, THE TRIGGER NEEDS `relative z-10`. The clickable
 * row is one stretched link with `after:inset-0`, which covers every other
 * cell and swallows the hover before the trigger sees it.
 *
 * NOT AN ACCESSIBILITY DEVICE. A tooltip is a mouse affordance; the callers
 * here keep the same names in a visually hidden list, which is what a screen
 * reader and a keyboard actually reach.
 *
 * PASSES THROUGH WHAT IT IS GIVEN. Under another `asChild` trigger (a dialog's,
 * say) Slot hands this component the ref and handlers meant for the button;
 * they go on to the tooltip trigger, which merges them onto the child, so both
 * the tooltip and the dialog still open.
 */
export function Hint({
  label,
  children,
  ...props
}: {
  /** The long form. Nothing is rendered when it is empty. */
  label: string;
  children: React.ReactNode;
} & React.ComponentProps<typeof TooltipTrigger>) {
  if (!label) return children;

  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild {...props}>{children}</TooltipTrigger>
        <TooltipContent sideOffset={6}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
