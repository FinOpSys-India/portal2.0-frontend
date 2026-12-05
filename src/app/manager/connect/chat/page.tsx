import type { Metadata } from "next";

import { chatApi, withInactiveStaff } from "@/lib/chat";
import { companyScope, managerApi, scoped, type Party } from "@/lib/manager";

import { ManagerInbox } from "./manager-inbox";

export const metadata: Metadata = { title: "Chat" };

/**
 * The chat inbox behind both Connect chat cards — 1.0 splits it across two
 * routes (`/am_chat_page`, `/am_chat_page_specialist`); the party rides in the
 * query instead, because the two screens differ only by which list they load.
 *
 * Two panes: threads on the left, the open thread on the right.
 */
export default async function ManagerChatPage({
  searchParams,
}: {
  searchParams: Promise<{
    company?: string;
    party?: string;
    conversation?: string;
  }>;
}) {
  const { company, party, conversation } = await searchParams;
  const forParty: Party = party === "specialist" ? "specialist" : "customer";

  /*
   * The contact lists are per company and there is no unscoped form — a roster
   * merged across companies would put two clients' people on one screen, which
   * is the same reason `companyId` is required everywhere else in chat.
   */
  const companyId = await companyScope(company);
  const [roster, companies] = await Promise.all([
    companyId ? chatApi.contacts(companyId, forParty) : [],
    // Request-cached: the layout's Reassign Specialists notice reads the same list.
    forParty === "specialist" ? managerApi.companies() : [],
  ]);
  const contacts = withInactiveStaff(
    roster,
    companies.find((c) => c.id === companyId)?.inactivePeople ?? [],
  );

  return (
    <ManagerInbox
      /*
       * REMOUNT ON A COMPANY SWITCH. The roster arrives as a prop but lives in
       * state from there on — rows gain a conversation id the moment one is
       * opened — and state does not reset just because the server re-rendered
       * with a different company's contacts. Without this the header switcher
       * changed the pill and left the previous client's people in the list.
       */
      key={companyId}
      contacts={contacts}
      party={forParty}
      companyId={companyId}
      // Set when the header bell sent the reader here, so the thread it was
      // counting is the one that opens.
      openConversationId={conversation}
      backHref={scoped("/manager/connect", companyId)}
    />
  );
}
