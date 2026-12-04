"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";

import { ChatInbox } from "@/components/portal/chat-inbox";
import { MeetingNote, useChatMeetings } from "@/components/portal/meeting-card";
import { Button } from "@/components/ui/button";
import type { ChatContact } from "@/lib/chat";
import type { Party } from "@/lib/manager";
import { meetingsEnabled, parseMeetingNote } from "@/lib/meetings";

/** The manager's inbox: the shared one, plus Schedule a Meeting and its cards. */
export function ManagerInbox({
  contacts,
  party,
  companyId,
  openConversationId,
  backHref,
}: {
  contacts: ChatContact[];
  party: Party;
  companyId?: string;
  openConversationId?: string;
  backHref: string;
}) {
  // Meetings are between the manager and the customer side only (the API
  // refuses specialists), so the specialist inbox never reads them.
  const meetingsOn = meetingsEnabled() && party === "customer" && !!companyId;
  const meetings = useChatMeetings(meetingsOn ? companyId : undefined);

  return (
    <ChatInbox
      contacts={contacts}
      role={party === "customer" ? "Client" : "Specialist"}
      companyId={companyId}
      openConversationId={openConversationId}
      backHref={backHref}
      action={
        meetingsOn
          ? (contact) => (
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/manager/meetings/new?company=${encodeURIComponent(companyId!)}&with=${contact.userId}`}
                >
                  <CalendarPlus aria-hidden />
                  Schedule a meeting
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
                  viewer="manager"
                  otherName={contact.name}
                  meetings={meetings}
                />
              ) : null
          : undefined
      }
    />
  );
}
