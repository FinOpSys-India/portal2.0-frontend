"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

import { CompanySwitcher } from "@/components/portal/company-switcher";
import {
  AccountMenu,
  NotificationBell,
} from "@/components/portal/portal-chrome";
import { PortalShell, type NavItem } from "@/components/portal/portal-shell";
import { ScopeMemory } from "@/components/portal/scope-memory";
import type { PillOption } from "@/components/portal/workspace-pill";

/**
 * The frame for the two portals whose reader works across companies: the
 * accounting manager and the specialist.
 *
 * Picking a company scopes the whole portal, not just the page you were on, so
 * the selection rides in `?company=` on every nav link. `profileHref` is the
 * one exception — that page is the reader's own record — but its link still
 * carries the scope, or visiting it would drop the selection.
 *
 * There is no unscoped state: the reader is always inside one company, the
 * first on their book until they pick another, which is 1.0's rule (its
 * All Companies option is a disabled placeholder). Pages resolve the same
 * default through `companyScope`.
 *
 * The manager and specialist shells were this same 68-line scaffold twice, in
 * two files, differing only in the arguments below.
 */
export type ScopedShellProps = {
  /** Where the logo links to, unscoped. */
  home: string;
  groupLabel?: string;
  /**
   * The sidebar, or a function of the company in scope when it differs per
   * company: the manager's service groups (Dec 2). Called with the picked
   * company, else the first on the book, which is the pages' own default.
   */
  nav: NavItem[] | ((company: string) => NavItem[]);
  /** The reader's own record, which the scope does not filter. */
  profileHref: string;
  user: { name: string; email: string; avatarUrl?: string | null };
  companies: PillOption[];
  /**
   * The bell, as a node rather than a number.
   *
   * A count forces the layout to have finished counting before the frame can
   * paint, and in the manager's case counting means sweeping the conversations
   * of every company it holds — eight requests to put one digit on an icon,
   * ahead of the nav, the page and everything the reader actually came for.
   * Taking the rendered bell instead lets a layout hand over a Suspense
   * boundary and let the number arrive late.
   */
  notifications?: React.ReactNode;
  /** The Meetings icon, beside the bell; a node for the same reason. */
  meetings?: React.ReactNode;
  /** See `PortalShell`: top-bar sections whose inner pages get the Back pill. */
  sections?: { href: string; label: string }[];
  children: React.ReactNode;
};

export function ScopedPortalShell(props: ScopedShellProps) {
  return (
    // useSearchParams client-renders everything up to the nearest boundary.
    // The fallback is the same shell with unscoped links, so the frame paints
    // immediately and hydration only rewrites the hrefs.
    <Suspense fallback={<Shell {...props} company="" />}>
      <Scoped {...props} />
    </Suspense>
  );
}

function Scoped(props: ScopedShellProps) {
  return (
    <>
      <ScopeMemory known={props.companies.map((c) => c.id)} />
      <Shell {...props} company={useSearchParams().get("company") ?? ""} />
    </>
  );
}

function Shell({
  home,
  groupLabel,
  nav,
  profileHref,
  user,
  companies,
  notifications,
  meetings,
  sections,
  company,
  children,
}: ScopedShellProps & { company: string }) {
  const query = company ? `?company=${encodeURIComponent(company)}` : "";
  // A group's pages already carry `?service=`, so the scope may be the second param.
  const scope = (href: string) =>
    company ? `${href}${href.includes("?") ? "&" : "?"}company=${encodeURIComponent(company)}` : href;
  const items = typeof nav === "function" ? nav(company || companies[0]?.id || "") : nav;

  return (
    <PortalShell
      home={`${home}${query}`}
      groupLabel={groupLabel}
      nav={items.map((item) => ({
        ...item,
        href: scope(item.href),
        children: item.children?.map((child) => ({ ...child, href: scope(child.href) })),
      }))}
      sections={sections}
      headerRight={
        <>
          <CompanySwitcher companies={companies} />
          {meetings}
          {notifications ?? <NotificationBell />}
          <AccountMenu user={user} profileHref={`${profileHref}${query}`} />
        </>
      }
    >
      {children}
    </PortalShell>
  );
}
