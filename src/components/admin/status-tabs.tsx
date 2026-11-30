import Link from "next/link";

import type { StatusTab } from "@/lib/admin";
import { cn } from "@/lib/utils";

const TABS: { tab: StatusTab; label: string }[] = [
  { tab: "active", label: "Active" },
  { tab: "inactive", label: "Inactive" },
];

/**
 * Active · Inactive over an admin list, each with its count.
 *
 * Links in `?tab=`, like `ProjectTabs`, so a shared link or the back button
 * lands on the same tab. Switching tab drops page and filters — page 3 of
 * Active means nothing on Inactive.
 */
export function StatusTabs({
  current,
  rows,
  path,
  label,
}: {
  current: StatusTab;
  rows: { inactive: boolean }[];
  /** The list's own path, e.g. `/admin/customers`. */
  path: string;
  /** The strip's accessible name, e.g. "Customer status". */
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex gap-1 border-b border-border">
      {TABS.map(({ tab, label }) => {
        const count = rows.filter((r) => r.inactive === (tab === "inactive")).length;
        const active = tab === current;
        return (
          <Link
            key={tab}
            href={tab === "active" ? path : `${path}?tab=${tab}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-150",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
              {count}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
