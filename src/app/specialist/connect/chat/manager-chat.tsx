"use client";

import { ChatInbox } from "@/components/portal/chat-inbox";
import type { ChatContact } from "@/lib/chat";
import { scoped } from "@/lib/manager";

/**
 * The specialist's chat: the same inbox as the manager's, over each accounting
 * manager they have worked with on this company. The current one is open to
 * write to; one made Inactive or replaced stays listed as Inactive.
 */
export function ManagerChat({
  contacts,
  companyId,
  openConversationId,
}: {
  contacts: ChatContact[];
  companyId: string;
  openConversationId?: string;
}) {
  return (
    <ChatInbox
      contacts={contacts}
      role="Accounting Manager"
      companyId={companyId}
      openConversationId={openConversationId}
      backHref={scoped("/specialist/connect", companyId)}
    />
  );
}
