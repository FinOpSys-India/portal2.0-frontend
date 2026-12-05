"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";

import { ChatInbox } from "@/components/portal/chat-inbox";
import { MeetingNote, useChatMeetings } from "@/components/portal/meeting-card";
import { Button } from "@/components/ui/button";
import type { ChatContact } from "@/lib/chat";
import { meetingsEnabled, parseMeetingNote } from "@/lib/meetings";

/**
 * The customer's chat: the same inbox as the manager's, over each accounting
 * manager this company has had. The current one is open to write to; one made
 * Inactive or replaced stays listed as Inactive, to read back.
 *
 * The workspace comes down as a prop rather than being read off the api: the
 * threads belong to the company, and the same customer in two companies is
 * talking to two different sets.
 */
export function ManagerChat({
  workspace,
  contacts,
  openConversationId,
}: {
  workspace: string;
  contacts: ChatContact[];
  openConversationId?: string;
}) {
  const meetingsOn = meetingsEnabled();
  // Off, nothing is read and every message stays a bubble.
  const meetings = useChatMeetings(meetingsOn ? workspace : undefined);

  return (
    <ChatInbox
      contacts={contacts}
      role="Accounting manager"
      companyId={workspace}
      openConversationId={openConversationId}
      backHref={`/customer/${workspace}/connect`}
      action={
        meetingsOn
          ? () => (
              <Button asChild variant="outline" size="sm">
                <Link href={`/customer/${workspace}/meetings/new`}>
                  <CalendarPlus aria-hidden />
                  Request a meeting
                </Link>
              </Button>
            )
          : undefined
      }
      renderNote={
        meetingsOn
          ? (contact, message) =>
              !message.deleted && parseMeetingNote(message.body) ? (
                <MeetingNote
                  message={message}
                  viewer="customer"
                  otherName={contact.name}
                  meetings={meetings}
                />
              ) : null
          : undefined
      }
    />
  );
}
