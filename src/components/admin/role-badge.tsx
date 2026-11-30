import { Badge } from "@/components/ui/badge";
import type { CustomerRole } from "@/lib/admin";
import { cn } from "@/lib/utils";

/**
 * Customer role chip.
 *
 * Both variants are muted — a role is a label, not an alert, and a solid
 * purple chip on every Owner row pulls the eye away from the data. Owner
 * keeps a faint brand tint and Team Member the avatar palette's blue, so the
 * two are separable at a glance.
 */
export function RoleBadge({ role }: { role: CustomerRole }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "border-transparent font-medium",
        role === "Owner"
          ? "bg-primary/10 text-primary"
          : "bg-[oklch(0.95_0.035_245)] text-[oklch(0.45_0.13_245)]",
      )}
    >
      {role}
    </Badge>
  );
}
