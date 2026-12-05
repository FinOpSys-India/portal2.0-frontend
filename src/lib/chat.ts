/**
 * The chat endpoints that no screen was calling.
 *
 * Threads, messages and uploads already run through lib/manager.ts, because the
 * manager's inbox owns them. What lives here is everything the portals render
 * but could not act on: the contact lists a first conversation is started from,
 * the signed link an attachment is actually opened with, the read receipt that
 * clears a badge, and the delete a sender is allowed to perform.
 *
 * ONE FILE FOR THREE PORTALS. Every route below is scope-checked server-side
 * against the caller being a side of the thread (`chatService.assertParticipant`)
 * rather than against a role, so the manager, the customer and the specialist
 * call exactly the same paths. An ADMIN reaches none of it — not by a role gate,
 * but because an admin is never one of a conversation's two sides.
 */

import { del, get, post, put } from "@/lib/http";
import { isInactive } from "@/lib/directory";
import {
  cannotSendText,
  personAvatarUrl,
  personName,
  toChatMessage,
  type BackendConversation,
  type BackendMessage,
  type PortalPerson,
} from "@/lib/portal";
import type { ChatMessage } from "@/lib/manager";
import { previewText } from "@/lib/meeting-note";
import {
  reactionName,
  toMessageReaction,
  type BackendReaction,
  type MessageReaction,
} from "@/lib/reactions";

/* -------------------------------------------------------------- contacts -- */

/**
 * One person a manager could be talking to on this company.
 *
 * THE PERSON IS THE ROW, NOT THE THREAD — which is the whole reason this
 * endpoint exists. The inbox was built from `GET /chat/conversations`, so it
 * listed only threads that already had messages: everyone who had never been
 * written to was invisible, and there was no way to start a first conversation
 * with them. Those people come back here with `conversationId: null`.
 */
export interface ChatContact {
  userId: number;
  name: string;
  /** Their picture, when they have one. Null draws their initials. */
  avatarUrl: string | null;
  email: string | null;
  /** "Owner" / "Team" for a customer; the service lines covered for a specialist. */
  roleLabel: string;
  /** Null until the first message — clicking such a row opens the thread. */
  conversationId: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unread: number;
  /** Set when the admin made them Inactive: the thread opens to read, not to send. */
  readOnly: string | null;
}

interface BackendContact {
  /**
   * `id`, not `userId`. A contact row is a PERSON — chatDto spreads
   * `projectDto.toPerson` into it, and that shape names the key `id`, unlike the
   * directory rows everywhere else in this app. Reading `userId` here got
   * `undefined` on every row: React warned that the list had no keys, the open
   * thread matched whichever row was first, and clicking one asked the backend
   * to open a conversation with nobody.
   */
  id: number;
  /** Still accepted, for a deployment that answers with the directory shape. */
  userId?: number;
  firstName: string;
  lastName: string;
  /** `projectDto.toPerson` builds one for every contact row. */
  avatarUrl?: string | null;
  email: string | null;
  roleLabel: string | null;
  specializations: { specializationName: string | null }[];
  conversationId: number | null;
  lastMessageAt: string | null;
  lastMessage: BackendMessage | null;
  unreadCount: number;
  /** `projectDto.toPerson` sends it; `HIBERNATED` is Inactive. */
  status?: string | null;
}

export function toContact(c: BackendContact): ChatContact {
  return {
    userId: c.userId ?? c.id,
    name: personName(c),
    avatarUrl: personAvatarUrl(c),
    email: c.email,
    roleLabel:
      // chatService names a client teammate "Team" and falls back to
      // "Customer"; the portal says "Team member" and "Client".
      ({ Team: "Team member", Customer: "Client" } as Record<string, string>)[c.roleLabel ?? ""] ??
      c.roleLabel ??
      c.specializations.map((s) => s.specializationName).filter(Boolean).join(", "),
    conversationId: c.conversationId === null ? null : String(c.conversationId),
    lastMessage: previewText(c.lastMessage?.body ?? ""),
    lastMessageAt: c.lastMessageAt ?? "",
    unread: c.unreadCount ?? 0,
    // Contacts carry no send state, but a staffed person on this company can
    // only be unsendable one way: switched off.
    readOnly: isInactive(c) ? cannotSendText("PARTICIPANT_INACTIVE") : null,
  };
}

/** One `GET /chat/conversations` row as an inbox row, keyed on the other side. */
export function toThreadRow(
  row: BackendConversation,
  roleLabel: string,
): ChatContact {
  return {
    userId: row.counterpart?.id ?? row.counterpart?.userId ?? row.id,
    name: personName(row.counterpart),
    avatarUrl: personAvatarUrl(row.counterpart),
    email: row.counterpart?.email ?? null,
    roleLabel,
    conversationId: String(row.id),
    lastMessage: previewText(row.lastMessage?.body ?? ""),
    lastMessageAt: row.lastMessageAt ?? "",
    unread: row.unreadCount ?? 0,
    readOnly:
      row.canSend === false ? cannotSendText(row.cannotSendReason) : null,
  };
}

/**
 * The manager's roster, plus the closed threads it no longer lists.
 *
 * The contact lists only name ACTIVE, staffed people, so a specialist made
 * Inactive or taken off the company dropped out of the inbox with their whole
 * history. Their thread still comes back from `GET /chat/conversations`, marked
 * unsendable; it goes at the bottom, Inactive and read-only, as on the
 * customer's and specialist's side. Only threads the server refuses to send
 * on: someone off the roster who could still be messaged stays out, as before.
 */
export function withClosedThreads(
  contacts: ChatContact[],
  conversations: BackendConversation[],
  kind: "customer" | "specialist",
): ChatContact[] {
  const listed = new Set(contacts.map((c) => c.userId));
  const closed = conversations
    .filter((row) => row.participantKind === kind.toUpperCase())
    // An empty label falls back to the inbox's own ("Specialist" / "Client").
    .map((row) => toThreadRow(row, ""))
    .filter((row) => row.readOnly && !listed.has(row.userId));
  return [...contacts, ...closed];
}

/**
 * Inactive specialists the manager never opened a thread with.
 *
 * `withClosedThreads` can only bring back someone who has a thread; one made
 * Inactive before anyone wrote to them still vanished. The company record
 * keeps them on its team, so they are listed from there: Inactive, read-only,
 * and with no thread to open, since the backend refuses to start one with them.
 */
export function withInactiveStaff(
  contacts: ChatContact[],
  people: (PortalPerson & { userId: number })[],
): ChatContact[] {
  const listed = new Set(contacts.map((c) => c.userId));
  const unstarted = people
    .filter((p) => p.userId && !listed.has(p.userId))
    .map((p) => ({
      userId: p.userId,
      name: p.name,
      avatarUrl: p.avatarUrl,
      email: null,
      roleLabel: "",
      conversationId: null,
      lastMessage: "",
      lastMessageAt: "",
      unread: 0,
      readOnly: cannotSendText("PARTICIPANT_INACTIVE"),
    }));
  return [...contacts, ...unstarted];
}

/* --------------------------------------------------------------- unread -- */

/** One thread with something in it the reader has not seen. */
export interface UnreadThread {
  conversationId: string;
  companyId: string;
  /** Named on every row, because the bell merges several companies into one list. */
  company: string;
  /** The person on the other end. */
  contact: string;
  /** The last thing they said, for a row that says what arrived. */
  preview: string;
  unread: number;
  /** ISO instant, so the merged list can be ordered across companies. */
  at: string;
}

/**
 * Everything unread, across every company the reader holds.
 *
 * ONE REQUEST PER COMPANY, because `?companyId=` is required on chat with no
 * exemption — a thread list merged server-side would put two clients' people on
 * one response, which is the rule the whole feature turns on. The merge happens
 * here instead, where the reader's own company list is the scope.
 *
 * READ-ONLY, deliberately. The obvious alternative — `POST /chat/conversations`
 * per company, which is open-or-return — would CREATE a thread with every
 * counterparty just to draw a bell, on every render. A conversation with unread
 * messages in it necessarily already exists, so listing is both cheaper and the
 * only one of the two that cannot have side effects.
 *
 * A company whose list fails contributes nothing rather than failing the bell:
 * this is a dropdown in the chrome, and a 402 on one unpaid account must not
 * blank the notifications for the others.
 *
 * ponytail: N requests wide, bounded by how many companies one person holds.
 * A cross-company endpoint is the fix if that stops being a handful.
 */
export async function unreadThreads(
  companies: { id: string; name: string }[],
): Promise<UnreadThread[]> {
  const perCompany = await Promise.all(
    companies.map(async (company) => {
      const data = await get<{ conversations: BackendConversation[] }>(
        `/chat/conversations?companyId=${encodeURIComponent(company.id)}`,
      ).catch(() => ({ conversations: [] as BackendConversation[] }));

      return data.conversations
        .filter((row) => (row.unreadCount ?? 0) > 0)
        .map((row) => ({
          conversationId: String(row.id),
          companyId: company.id,
          company: row.companyName ?? company.name,
          contact: personName(row.counterpart),
          preview: previewText(row.lastMessage?.body ?? ""),
          unread: row.unreadCount ?? 0,
          at: row.lastMessageAt ?? "",
        }));
    }),
  );

  // Newest first, across companies. ISO instants, so this is a text compare.
  return perCompany.flat().sort((a, b) => b.at.localeCompare(a.at));
}

export const chatApi = {
  /**
   * Who the manager could chat with on one company, by side of the account.
   *
   * ACCOUNTING_MANAGER only — the one role gate on this feature, and it is on
   * the two lists that answer "who could I start a chat with". Nobody else has
   * that choice: a customer and a specialist each have exactly one counterpart,
   * which `POST /chat/conversations` resolves from the company alone.
   */
  async contacts(
    companyId: string,
    kind: "customer" | "specialist",
  ): Promise<ChatContact[]> {
    const scope = `companyId=${encodeURIComponent(companyId)}`;
    const [data, history] = await Promise.all([
      get<{ contacts: BackendContact[] }>(
        `/chat/contacts/${kind === "specialist" ? "specialists" : "customers"}?${scope}`,
      ),
      // Only for the closed threads below; the roster stands without them.
      get<{ conversations: BackendConversation[] }>(
        `/chat/conversations?${scope}`,
      ).catch(() => ({ conversations: [] as BackendConversation[] })),
    ]);
    return withClosedThreads(
      data.contacts.map(toContact),
      history.conversations,
      kind,
    );
  },

  /**
   * A customer's or specialist's threads on one company, one row per
   * accounting manager they have talked to — the current one first, then any
   * previous ones, read-only once they were made Inactive or replaced.
   *
   * Call after `openThread`, which creates the current manager's thread when it
   * is new; this list returns only threads that exist.
   */
  async threads(companyId: string): Promise<ChatContact[]> {
    const data = await get<{ conversations: BackendConversation[] }>(
      `/chat/conversations?companyId=${encodeURIComponent(companyId)}`,
    );
    return data.conversations
      .map((row) => toThreadRow(row, "Accounting manager"))
      // Stable, so each half keeps the server's newest-first order.
      .sort((a, b) => Number(!!a.readOnly) - Number(!!b.readOnly));
  },

  /**
   * A short-lived signed link to one attachment.
   *
   * Fetched on click rather than rendered with the message: the link expires in
   * about a minute, so one minted when the thread loaded would be dead before
   * anyone reached the bottom of it.
   */
  async downloadUrl(attachmentId: number): Promise<string> {
    const data = await get<{ url: string }>(
      `/chat/attachments/${attachmentId}/download-url`,
    );
    return data.url;
  },

  /**
   * Clear the badge on a thread the viewer has just read.
   *
   * `upToMessageId` is omitted, which marks everything currently unread — the
   * screen shows the whole thread at once, so "up to here" and "all of it" are
   * the same statement.
   */
  async markRead(conversationId: string): Promise<number> {
    const data = await post<{ unreadCount: number }>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
      {},
    );
    return data.unreadCount;
  },

  /** Everything unread across every thread on one company. The nav badge. */
  async unreadCount(companyId: string): Promise<number> {
    const data = await get<{ unreadCount: number }>(
      `/chat/unread-count?companyId=${encodeURIComponent(companyId)}`,
    );
    return data.unreadCount;
  },

  /**
   * Remove one of your OWN messages. The server refuses anything else with
   * CHAT_MESSAGE_DELETE_FORBIDDEN, so the control is only offered where `mine`
   * is true — the check here is the courtesy, the one there is the rule.
   */
  async deleteMessage(messageId: string): Promise<void> {
    await del(`/chat/messages/${encodeURIComponent(messageId)}`);
  },

  /**
   * Set the viewer's reaction on a message, or on one file inside it.
   *
   * `PUT`, and the method is the semantics: this SETS the reaction rather than
   * toggling it, so sending "love" twice leaves one "love" and sending "like"
   * after it replaces it. One reaction per person per target — which is why the
   * remove below needs no emoji.
   *
   * `reaction` IS A NAME, NOT THE CHARACTER. The API takes a server-side enum
   * (`"love"`, `"like"`); the emoji is this client's rendering of it and never
   * goes over the wire. An unmapped emoji is refused here rather than sent, so
   * a picker that grows a seventh entry before the backend does fails on the
   * click with something readable instead of a 400 out of validation.
   *
   * `attachmentId` moves the target from the message to one of its files. The
   * path is keyed on the message either way — the id narrows it.
   *
   * NULL MEANS "THE SERVER DID NOT SAY". The spec states no response body, so a
   * 204 or a bare `{ success: true }` is possible, and the caller keeps its
   * optimistic state in that case. Returning `[]` instead — which is what this
   * did before — reads an empty answer as "no reactions" and wipes every chip
   * off a message that has them.
   */
  async setReaction(
    messageId: string,
    emoji: string,
    attachmentId?: number,
  ): Promise<MessageReaction[] | null> {
    const reaction = reactionName(emoji);
    if (!reaction) throw new Error(`${emoji} isn't one of the reactions.`);

    const data = await put<{ reactions?: BackendReaction[] }>(
      `/chat/messages/${encodeURIComponent(messageId)}/reaction`,
      attachmentId === undefined ? { reaction } : { reaction, attachmentId },
    );
    return data?.reactions?.map(toMessageReaction) ?? null;
  },

  /**
   * Take the viewer's reaction off a message, or off one of its files.
   *
   * No emoji and no body: under the PUT above a person holds at most one
   * reaction per target, so "remove mine" is already a complete instruction.
   *
   * `attachmentId` rides in the QUERY STRING rather than a body, which is what
   * the API asks for and also the only reliable way to send it — DELETE bodies
   * are dropped by enough proxies and fetch implementations that one would be a
   * silent way to clear the reaction on the MESSAGE instead of on the file.
   *
   * Returns the same "null means the server did not say" as `setReaction`.
   */
  async clearReaction(
    messageId: string,
    attachmentId?: number,
  ): Promise<MessageReaction[] | null> {
    const query =
      attachmentId === undefined
        ? ""
        : `?attachmentId=${encodeURIComponent(attachmentId)}`;

    const data = await del<{ reactions?: BackendReaction[] }>(
      `/chat/messages/${encodeURIComponent(messageId)}/reaction${query}`,
    );
    return data?.reactions?.map(toMessageReaction) ?? null;
  },
};

/** Re-exported so a screen importing the thread's shape needs one import. */
export type { ChatMessage };
export { toChatMessage };
