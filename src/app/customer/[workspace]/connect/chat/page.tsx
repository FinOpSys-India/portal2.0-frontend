import type { Metadata } from "next";

import { NoManagerYet } from "@/components/portal/no-manager-yet";
import { chatApi } from "@/lib/chat";
import { customerApi } from "@/lib/customer";

import { ManagerChat } from "./manager-chat";

export const metadata: Metadata = { title: "Chat" };

export default async function CustomerChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ conversation?: string }>;
}) {
  const [{ workspace }, { conversation }] = await Promise.all([
    params,
    searchParams,
  ]);
  // In order, not in parallel: opening creates the current manager's thread
  // when it is new, and the list only returns threads that exist.
  const current = await customerApi.thread(workspace);
  const contacts = await chatApi.threads(workspace);

  // No thread until the company is staffed — see `openThread` — and nothing
  // from a previous manager to read back either.
  if (!contacts.length) {
    return <NoManagerYet backHref={`/customer/${workspace}/connect`} />;
  }

  return (
    <ManagerChat
      workspace={workspace}
      contacts={contacts}
      // The bell's thread, else the current manager's.
      openConversationId={conversation ?? current.id ?? contacts[0].conversationId!}
    />
  );
}
