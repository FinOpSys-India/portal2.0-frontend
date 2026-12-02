import {
  Banknote,
  BookOpen,
  ChartColumn,
  FolderKanban,
  Folders,
  HandCoins,
  Receipt,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { ServiceTab } from "@/lib/portal";

/**
 * The icon beside each service group in a sidebar: the customer's and, since
 * Dec 2, the accounting manager's, so a service looks the same in both.
 */
export const SERVICE_ICONS = {
  all: FolderKanban,
  bookkeeping: BookOpen,
  payroll: Banknote,
  tax: Receipt,
  "accounts-payable": Wallet,
  "accounts-receivable": HandCoins,
  analytics: ChartColumn,
  other: Folders,
} satisfies Record<ServiceTab, LucideIcon>;
