import type { Metadata } from "next";

import { NoManagerYet } from "@/components/portal/no-manager-yet";
import { companyScope, specialistApi } from "@/lib/specialist";

import { ManagerChat } from "./manager-chat";

export const metadata: Metadata = { title: "Chat" };

/**
 * `?company=` is the header switcher's selection, and it decides WHICH threads
 * these are. A specialist works several companies, each with its own accounting
 * manager and its own conversations; without it every screen opened the first
 * company's thread and a message about any other one was invisible here.
 */
export default async function SpecialistChatPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string; conversation?: string }>;
}) {
  const { company: picked, conversation } = await searchParams;
  const company = await companyScope(picked);
  // In order, not in parallel: opening creates the current manager's thread
  // when it is new, and the list only returns threads that exist.
  const current = await specialistApi.thread(company);
  const contacts = await specialistApi.threads(company);

  // No company scoped, or none staffed and no earlier thread to read back.
  if (!company || !contacts.length) {
    return <NoManagerYet backHref="/specialist/connect" />;
  }

  return (
    <ManagerChat
      /*
       * A company switch is a thread switch here. The inbox keeps its rows in
       * state, so without a remount the previous company's managers stayed
       * listed after the header switcher moved on.
       */
      key={company}
      contacts={contacts}
      companyId={company}
      // The bell's thread, else the current manager's.
      openConversationId={conversation ?? current.id ?? contacts[0].conversationId!}
    />
  );
}
