"use client";

import {
  Building2,
  FileText,
  FolderKanban,
  MessageSquare,
  UserRound,
  Users,
  Wrench,
} from "lucide-react";

import type { NavItem } from "@/components/portal/portal-shell";
import {
  ScopedPortalShell,
  type ScopedShellProps,
} from "@/components/portal/scoped-portal-shell";
import { SERVICE_ICONS } from "@/components/portal/service-icons";
import { SERVICE_TABS, serviceHref, type ServiceTab } from "@/lib/portal";

/**
 * 1.0's seven items. Not in 1.0's order since Dec 2: the work comes first (the
 * service groups that replace Projects and Documents, then Connect), and the
 * directories after it.
 *
 * NOT 1.0's labels. 1.0 names five of them in the singular — "Customer",
 * "File" — while every one of those screens is a LIST and titles itself in the
 * plural, so the sidebar and the page it opened disagreed about what the user
 * was looking at. Each label is the destination's own heading now: a nav item
 * is a promise about where it goes, and "File" opening "All Documents" is a
 * broken one.
 *
 * No exceptions left. Documents used to be one: the page headed itself "All
 * Documents" while the sidebar said "Documents", because in a column of
 * one-word labels that "All" reads as a qualifier distinguishing it from some
 * other documents screen there isn't one of. The pages dropped it instead —
 * every screen that lists files now says Documents, the heading, the tab title
 * and the project-detail section included.
 *
 * No Tasks board. A manager staffs the work and reads it per project; the
 * cross-book task list was this port's own addition and is gone again — tasks
 * are the specialist's screen.
 */
const NAV: NavItem[] = [
  { href: "/manager/projects", label: "Projects", icon: FolderKanban },
  { href: "/manager/documents", label: "Documents", icon: FileText },
  { href: "/manager/connect", label: "Connect", icon: MessageSquare },
  { href: "/manager/customers", label: "Customers", icon: Users },
  { href: "/manager/specialists", label: "Specialists", icon: Wrench },
  { href: "/manager/companies", label: "Companies", icon: Building2 },
  { href: "/manager/profile", label: "Profile", icon: UserRound },
];

/** What each service group holds: the two lists, narrowed by `?service=`. */
const SERVICE_PAGES = [
  { path: "/manager/projects", label: "Projects" },
  { path: "/manager/documents", label: "Documents" },
];

/**
 * The sidebar for one company (Dec 2), as the customer's is: each service it
 * pays for is a group with its own Projects and Documents, in place of the flat
 * Projects and Documents rows. A company with no services keeps the flat rows,
 * so the lists are never without a way in.
 */
function navFor(groups: ServiceTab[]): NavItem[] {
  if (!groups.length) return NAV;
  const rows: NavItem[] = groups.map((tab) => {
    const pages = SERVICE_PAGES.map((page) => ({
      href: serviceHref(page.path, tab),
      label: page.label,
      query: { service: tab },
    }));
    return {
      // The row opens its first page: on the collapsed rail it is all there is.
      href: pages[0].href,
      label: SERVICE_TABS.find((t) => t.tab === tab)?.label ?? tab,
      icon: SERVICE_ICONS[tab],
      children: pages,
    };
  });
  return NAV.flatMap((item) =>
    item.href === "/manager/projects" ? rows : item.href === "/manager/documents" ? [] : [item],
  );
}

/** Accounting manager portal frame. */
export function ManagerShell({
  services,
  ...props
}: Omit<ScopedShellProps, "home" | "groupLabel" | "nav" | "profileHref"> & {
  /** Each company's service groups, by company id. See `serviceGroups`. */
  services: Record<string, ServiceTab[]>;
}) {
  return (
    <ScopedPortalShell
      {...props}
      home="/manager/projects"
      nav={(company) => navFor(services[company] ?? [])}
      sections={[{ href: "/manager/meetings", label: "Meetings" }]}
      profileHref="/manager/profile"
    />
  );
}
