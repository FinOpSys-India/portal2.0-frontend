"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        // Light purple on hover, matching the sidebar. Duration and easing are
        // the module's, so a row and a nav item feel like the same surface.
        "border-b transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-accent has-aria-expanded:bg-accent data-[state=selected]:bg-accent",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-12 px-4 text-left align-middle font-medium break-words whitespace-normal text-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

/**
 * CELLS WRAP, SO A TABLE FITS ITS CARD INSTEAD OF SCROLLING (Dec 1).
 *
 * Text breaks at spaces onto the next line, and a group inside a cell — a
 * date and its Overdue badge, an avatar and a name — drops its second half to
 * the next line when the column is narrow. A row of buttons or links, which
 * is every Actions column, stays on one line (Dec 1): stacked icons read as a
 * broken row, not a narrow one. At a
 * desktop width nothing wraps; at 1024px or 200% zoom the rows grow taller
 * rather than the table growing wider than the page. Words are never split
 * mid-word: breaking anywhere turned "Bookkeeping" into "Bookkee / ping".
 *
 * Until now every cell was `whitespace-nowrap` with an ellipsis, and the sum
 * of those unbreakable widths pushed the Documents table 190px past its card.
 *
 * THE CAP STAYS. `max-w-96` trims a long column's preferred width so the
 * remaining space is shared out; it does not bind during the table's width
 * distribution on its own, which is why wrapping is what actually fits it.
 * One unbroken run longer than the column (a 100-letter "word") can still
 * widen it, and the container's `overflow-x-auto` is the backstop for that.
 *
 * NOT ON A SPANNING CELL. The empty-state row is one `colSpan` cell carrying a
 * centered sentence across the whole table; capped, it would center that
 * sentence inside the first 24rem and leave the rest of the row blank.
 */
function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "max-w-96 px-4 py-4 align-middle break-words whitespace-normal [&>*]:flex-wrap [&>*:has(>a)]:flex-nowrap [&>*:has(>button)]:flex-nowrap [&[colspan]]:max-w-none [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
