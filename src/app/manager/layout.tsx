import type { Metadata } from "next";
import { Suspense } from "react";

import { ManagerShell } from "@/components/manager/manager-shell";
import { MeetingsLink } from "@/components/portal/meetings-link";
import { NotificationBell } from "@/components/portal/portal-chrome";
import { ReassignNotice } from "@/components/portal/reassignment";
import { dayLabel, managerApi, unreadConversations } from "@/lib/manager";
import { groupMeetings, meetingsApi, meetingsEnabled } from "@/lib/meetings";
import { reassignmentNotifications, serviceGroups } from "@/lib/portal";

export const metadata: Metadata = {
  title: { default: "Manager – FinOpSys", template: "%s – Manager – FinOpSys" },
};

/**
 * The bell's list, off the critical path.
 *
 * `conversations()` sweeps every company this manager holds — eight requests,
 * each of which re-authenticates and re-checks access before it reads anything.
 * Awaited in the layout it delayed the entire frame, nav included, to fill one
 * dropdown. Behind a boundary it arrives whenever it arrives and the bell simply
 * starts empty.
 */
async function UnreadBell() {
  /*
   * Swallowed, not awaited hard. Suspense covers SLOW, not FAILED: an
   * unhandled throw in here escapes the boundary and the route's error.tsx
   * replaces the whole page. That is what turned one 504 on the eight-company
   * conversation sweep into "Something went wrong" on /manager/projects/:id,
   * whose own project, task and document reads had all returned 200. A list
   * nobody can read is worth zero, so it renders empty.
   */
  const [conversations, pending, projects] = await Promise.all([
    managerApi.conversations().catch(() => []),
    managerApi.reassignments().catch(() => []),
    // The same cached sweep the Projects page reads, so no extra request there.
    managerApi.projects().catch(() => []),
  ]);

  return (
    <NotificationBell
      items={[
        // Needs Reassignment first (Nov 17): it is work, not a message.
        ...reassignmentNotifications(pending, "specialist"),
        /*
         * A project is In review once a specialist sends a task for approval
         * (Nov 25). One row per project, linked to it, where Approve and Send
         * Back are; it leaves the bell when the manager answers. Nothing to
         * mark read: the state is the notification.
         */
        ...projects
          .filter((p) => p.status === "In review" && !p.inactive)
          .map((p) => ({
            id: `review-${p.id}`,
            href: `/manager/projects/${encodeURIComponent(p.id)}?company=${encodeURIComponent(p.companyId)}`,
            company: p.company,
            contact: "Ready for review",
            preview: `${p.name} has work waiting for your approval.`,
            unread: 1,
            when: "",
          })),
        ...unreadConversations(conversations).map((c) => ({
          id: c.id,
          /*
           * Company AND party AND thread. The manager's inbox is scoped by both —
           * `/chat/contacts/...` is per company and per side of the account — so a
           * link carrying less than all three lands on a roster the message is not
           * in. The inbox reads `?conversation=` and opens that row.
           */
          href: `/manager/connect/chat?company=${encodeURIComponent(c.companyId)}&party=${c.party}&conversation=${encodeURIComponent(c.id)}`,
          company: c.company,
          contact: c.contact,
          preview: c.lastMessage,
          unread: c.unread,
          when: c.lastMessageAt ? dayLabel(c.lastMessageAt) : "",
        })),
      ]}
    />
  );
}

/**
 * The Meetings icon's number: requests across every company that wait on this
 * manager. The same company sweep as the bell, behind its own boundary and
 * swallowed for the same reasons — a count nobody can read is zero.
 */
async function MeetingsBadge() {
  const { meetings } = await meetingsApi
    .listAll()
    .catch(() => ({ meetings: [] }));
  return (
    <MeetingsLink
      href="/manager/meetings"
      count={groupMeetings(meetings, "manager").needsReply.length}
    />
  );
}

export default async function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Only what the frame cannot be drawn without: the reader's name for the
  // account menu, and the companies for the switcher.
  const [profile, companies, reassignments] = await Promise.all([
    managerApi.profile(),
    managerApi.companies(),
    // Built from the same cached company rows, so no extra request.
    managerApi.reassignments().catch(() => []),
  ]);

  // Inactive companies are frozen (Nov 16): off the switcher, name kept
  // on the Companies list.
  const open = companies.filter((c) => !c.inactive);

  return (
    <ManagerShell
      user={{ name: profile.fullName, email: profile.email, avatarUrl: profile.avatarUrl }}
      companies={open.map(({ id, name }) => ({ id, name }))}
      /*
       * Each company's service groups for the sidebar (Dec 2), from the
       * services it pays for. Not from its projects too, as the customer's
       * are: that is a project read per company before the frame can paint.
       *
       * ponytail: a project under a service the company no longer pays for
       * has no group; its list still opens by URL. Add the projects here if
       * lapsed services turn out to matter.
       */
      services={Object.fromEntries(open.map((c) => [c.id, serviceGroups(c.activeServices, [])]))}
      notifications={
        <Suspense fallback={<NotificationBell />}>
          <UnreadBell />
        </Suspense>
      }
      meetings={
        meetingsEnabled() ? (
          <Suspense
            fallback={<MeetingsLink href="/manager/meetings" count={0} />}
          >
            <MeetingsBadge />
          </Suspense>
        ) : undefined
      }
    >
      <ReassignNotice
        title="Reassign specialists"
        description="An assigned specialist is inactive. Choose a replacement for each affected service. Open projects will move to the new specialist."
        items={reassignments}
        hrefBase="/manager/companies/"
      />
      {children}
    </ManagerShell>
  );
}
