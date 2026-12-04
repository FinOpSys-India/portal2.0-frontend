"use client";

import * as React from "react";
import {
  Download,
  Paperclip,
  SendHorizontal,
  Smile,
  SmilePlus,
  Trash2,
} from "lucide-react";

import { InitialsAvatar } from "@/components/admin/initials-avatar";
import {
  FileChip,
  PreviewDialog,
  saveFile,
} from "@/components/portal/file-preview";
import { Hint } from "@/components/portal/hint";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { chatApi } from "@/lib/chat";
import { ApiError } from "@/lib/http";
import { splitLinks } from "@/lib/links";
import {
  keepTombstones,
  loadTombstones,
  mergeTombstones,
  pollWhileOffline,
  subscribeToThread,
} from "@/lib/chat-realtime";
import {
  dayLabel,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  messageTime,
  type ChatAttachment,
  type ChatMessage,
} from "@/lib/manager";
import { cannotSendText } from "@/lib/portal";
import {
  clearLocal,
  COMPOSER_EMOJI,
  REACTIONS,
  setLocal,
  type MessageReaction,
} from "@/lib/reactions";
import { cn } from "@/lib/utils";

/**
 * One chat thread: who you are talking to, the messages, the composer.
 *
 * Loading and sending arrive as functions rather than an api object, because
 * the two portals that use this reach different endpoints — the manager's
 * messages hang off a conversation id, the specialist has exactly one thread
 * and no id to pass.
 */
export function ChatThread({
  contact,
  contactAvatarUrl,
  badge,
  meta,
  load,
  send,
  sendFile,
  conversationId,
  onRead,
  action,
  renderNote,
  readOnly = null,
}: {
  /** The counterparty. Drives the avatar and the composer's label. */
  contact: string;
  /** Their picture, when they have one. Null draws their initials. */
  contactAvatarUrl?: string | null;
  /** Optional chip beside the name, e.g. their role. */
  badge?: React.ReactNode;
  /** Optional right-aligned detail, e.g. the company. */
  meta?: React.ReactNode;
  load: () => Promise<ChatMessage[]>;
  send: (body: string) => Promise<ChatMessage>;
  /** Enables the attach button. Omit where the thread takes text only. */
  sendFile?: (file: File) => Promise<ChatMessage>;
  /**
   * The thread being read. Supplied by every caller that has one, so opening it
   * can clear the badge — without it the unread count survived being read.
   */
  conversationId?: string | null;
  /** Told the new unread total after a read receipt, so a badge can follow. */
  onRead?: (unread: number) => void;
  /** A button at the end of the header, e.g. Schedule a Meeting. */
  action?: React.ReactNode;
  /**
   * Draws a message some other way, or answers null to leave it a bubble. The
   * meeting cards use it: a meeting note is a card, everything else is text.
   */
  renderNote?: (message: ChatMessage) => React.ReactNode | null;
  /**
   * Why nothing can be sent here — the other side is Inactive, or the thread
   * was reassigned. Set, the composer gives way to this line: the history stays
   * readable, but there is no field to type into a message that would bounce.
   */
  readOnly?: string | null;
}) {
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  /**
   * Why the pane is empty, when it is empty for a reason.
   *
   * `null` messages means "still loading" and draws the spinner, so a REJECTED
   * load left that spinner turning for ever — the thread looked like it was
   * still working when it had already given up. The catch below resolves the
   * pane either way; this says which of the two empties it is.
   */
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  /*
   * Starts from the prop, and also flips on a refused send: someone made
   * Inactive while this pane was open is only learned from the 409.
   */
  const [blocked, setBlocked] = React.useState(readOnly);
  const endRef = React.useRef<HTMLDivElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  /**
   * Put a message into the thread exactly once.
   *
   * Every path that adds one goes through here — the send, the attach, and the
   * socket — because the same message legitimately arrives twice: once as the
   * POST's response and once as the row the socket echoes back to its own
   * author. Keyed by id, whichever lands second replaces the first rather than
   * appearing beside it, and the race between them stops mattering.
   */
  const merge = React.useCallback((incoming: ChatMessage) => {
    setMessages((rows) => {
      const next = [
        ...(rows ?? []).filter((m) => m.id !== incoming.id),
        incoming,
      ];
      // The server's clock, not arrival order: a live row can land while an
      // older page is still being read.
      return next.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    });
  }, []);

  /*
   * `load` is a fresh closure on every render, so the effect keys off the
   * contact instead — remounting on a thread switch is the caller's job, and
   * both callers pass `key`.
   *
   * THE TOMBSTONES COME FROM SOMEWHERE ELSE. `listMessages` filters deleted
   * rows out server-side, so the page alone cannot say that a message was ever
   * deleted: "This message was deleted" survived only in the tab that watched
   * it happen and was gone on the next reload. `loadTombstones` reads those ids
   * from the database the socket already subscribes to. Fetched alongside the
   * page rather than after it — neither needs the other, and the thread should
   * not wait on the slower of the two twice over.
   */
  React.useEffect(() => {
    let live = true;
    Promise.all([
      load(),
      conversationId ? loadTombstones(conversationId) : [],
    ])
      .then(([rows, tombstones]) => {
        if (!live) return;
        setLoadFailed(false);
        setMessages(mergeTombstones(rows, tombstones));
      })
      // An unhandled rejection here is the whole of SP-31: `messages` stayed
      // null, so the spinner spun for as long as the tab was open and the
      // reader had nothing to act on. A thread that cannot be read says so.
      .catch(() => {
        if (!live) return;
        setLoadFailed(true);
        setMessages([]);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact]);

  /*
   * Opening a thread is what marks it read — nothing did, so a badge counted
   * messages the user had already looked at until the next message arrived.
   *
   * Separate from the load effect and deliberately not awaited by it: a failed
   * receipt must leave the messages on screen. The worst case is a stale badge,
   * which is what the code did every time before.
   */
  React.useEffect(() => {
    if (!conversationId) return;
    let live = true;
    chatApi
      .markRead(conversationId)
      .then((unread) => {
        if (live) onRead?.(unread);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  /*
   * LIVE UPDATES.
   *
   * `merge` rather than a plain append, and that is the whole fix for the
   * duplicate: sending already puts the returned message into state, and the
   * socket then delivers that same row back to its own author. Keyed by id,
   * the second arrival replaces the first instead of appearing beside it.
   *
   * Ordering is by `sentAt` because a live row can land while an older page is
   * still being read, and the server's clock is the only one worth trusting.
   *
   * A NULL SUBSCRIPTION IS NOT NOTHING TO DO. The socket needs a Supabase
   * publishable key in this bundle and a project secret on the backend, and a
   * deployment missing either got no live updates and no fallback — the other
   * portal's reply sat on the server until somebody reloaded, which is not a
   * conversation.
   *
   * NEITHER IS A CHANNEL THAT OPENS AND THEN DIES, which is the same silence
   * from one step further along: a token Realtime refuses, a missing RLS policy,
   * a dropped connection. `onHealth` reports both, so the poll covers every way
   * the socket stops delivering rather than only the one where it never opened
   * — and stops again the moment it recovers.
   */
  React.useEffect(() => {
    if (!conversationId) return;

    let live = true;
    let teardown = () => {};

    /*
     * A re-read, not a reset. The API never returns a deleted row, so handing
     * its answer straight to `setMessages` erased every tombstone on screen —
     * and where there is no socket this runs every 8 seconds, which is why the
     * other side's delete showed nothing at all. `keepTombstones` holds on to
     * the rows the page dropped from inside its own window.
     */
    const reload = () =>
      load()
        .then((rows) => {
          if (live) setMessages((known) => keepTombstones(rows, known));
        })
        // A background re-read, so a failure leaves what is on screen alone.
        // Caught rather than left to reject: this runs every 8 seconds while
        // the socket is down, and each failure was an unhandled rejection.
        .catch(() => {});

    // The fallback, gated on the channel's health: it runs while the socket is
    // not delivering and at no other time.
    const poll = pollWhileOffline(reload);

    subscribeToThread(conversationId, {
      onMessage: merge,
      // The payload could not describe the message — an attachment-only row.
      // Re-read the thread rather than render an empty bubble.
      onReload: reload,
      // Marked, not removed: the other side's bubble becomes "This message was
      // deleted" in place. Dropping the row instead would erase the fact that
      // anything was ever said, and shift every bubble under it.
      onDelete: (id) =>
        setMessages((rows) =>
          (rows ?? []).map((m) =>
            m.id === id
              ? { ...m, deleted: true, body: "", attachments: [], reactions: [] }
              : m,
          ),
        ),
      // Only while the thread is on screen — an unmounted one must not keep
      // polling, and a status arriving after teardown must not restart it.
      onHealth: (healthy) => {
        if (live) poll.onHealth(healthy);
      },
    }).then((stop) => {
      // Resolved after an unmount that already ran: stop it immediately rather
      // than leaving a socket open on a thread nobody is looking at.
      if (!live) {
        stop?.();
        return;
      }
      if (stop) {
        teardown = () => {
          stop();
          poll.stop();
        };
        return;
      }
      // No channel at all — no keys here, or a 503 from the token endpoint.
      // ponytail: a fixed 8s re-read of the open thread, and only while it is
      // open. Configure the Supabase keys and this never runs.
      poll.onHealth(false);
      teardown = poll.stop;
    });

    return () => {
      live = false;
      poll.stop();
      teardown();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, merge]);

  React.useEffect(() => {
    endRef.current?.scrollIntoView();
  }, [messages]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;

    setSending(true);
    setFailure(null);
    try {
      merge(await send(body));
      setDraft("");
    } catch (err) {
      if (refused(err)) return;
      console.error(err);
      setFailure("We couldn’t send your message. Try again.");
    } finally {
      setSending(false);
    }
  }

  /**
   * Turned into a tombstone before the request returns, and put back if it
   * fails. A delete that leaves the bubble intact until a round trip finishes
   * reads as a broken button and gets clicked twice.
   *
   * THE ROW STAYS. The backend's delete is soft — `chat_messages.deleted_at` —
   * and what the sender sees here is what the other side gets over the socket:
   * the bubble in place, saying it was deleted. Filtering it out instead left
   * the two screens disagreeing about whether a message had ever existed.
   *
   * `body`, `attachments` and `reactions` are cleared along with the flag, so
   * nothing that was in the message survives in this tab's memory. The bytes of
   * an attachment are a separate question the server answers: chatService
   * refuses to sign a download for a deleted message's file.
   */
  async function remove(message: ChatMessage) {
    // Worth one question: it is not undoable, and it is not private to the
    // person clicking — the other side's bubble becomes a tombstone too. Same
    // native prompt the document delete asks with.
    if (!window.confirm("Delete this message? This action can’t be undone.")) return;

    const previous = messages;
    setMessages((rows) =>
      (rows ?? []).map((m) =>
        m.id === message.id
          ? { ...m, deleted: true, body: "", attachments: [], reactions: [] }
          : m,
      ),
    );
    try {
      await chatApi.deleteMessage(message.id);
    } catch (err) {
      setMessages(previous);
      console.error(err);
      setFailure("We couldn’t delete your message. Try again.");
    }
  }

  /**
   * Move the viewer's reaction, or take it off — on a message, or on one file.
   *
   * TWO ENDPOINTS, ONE BUTTON. The API sets with `PUT` and removes with
   * `DELETE`, so the click has to decide which it is: pressing the chip already
   * held is the remove, anything else is a set. Sending the PUT for both would
   * make the held chip un-pressable — re-setting the same reaction is a no-op
   * under PUT, so it would never come off.
   *
   * ONE REACTION PER PERSON PER TARGET, and the target is the thing `file`
   * picks out. A file and the message carrying it are separate targets: someone
   * can hold 👍 on the message and ❤️ on the spreadsheet inside it, which is
   * why the state below is read and written per target rather than per message.
   *
   * OPTIMISTIC, and it has to be: the chip moves on the click rather than on
   * the round trip, because a reaction that waits reads as a dead button and
   * gets pressed twice.
   *
   * The server's list replaces the guess when it sends one. When it does NOT —
   * the endpoints may answer 204 — the optimistic state stands rather than
   * being cleared, and the next thread read reconciles it. Somebody else's
   * reaction landing mid-flight is the case the server's answer exists to
   * settle, so it is preferred wherever it is given.
   *
   * Written straight into `setMessages` rather than through `merge`: this
   * changes one field of a message already on screen, where `merge` replaces a
   * whole row and would drop the attachments a live payload never carries.
   */
  async function react(
    message: ChatMessage,
    emoji: string,
    file?: ChatAttachment,
  ) {
    const previous = file ? file.reactions : message.reactions;
    const clearing = previous.some((r) => r.mine && r.emoji === emoji);

    const patch = (reactions: MessageReaction[]) =>
      setMessages((rows) =>
        (rows ?? []).map((m) => {
          if (m.id !== message.id) return m;
          if (!file) return { ...m, reactions };
          return {
            ...m,
            attachments: m.attachments.map((a) =>
              a.id === file.id ? { ...a, reactions } : a,
            ),
          };
        }),
      );

    patch(clearing ? clearLocal(previous) : setLocal(previous, emoji));
    try {
      const served = clearing
        ? await chatApi.clearReaction(message.id, file?.id)
        : await chatApi.setReaction(message.id, emoji, file?.id);
      if (served) patch(served);
    } catch (err) {
      patch(previous);
      console.error(err);
      setFailure("We couldn’t add your reaction. Try again.");
    }
  }

  async function attach(file: File) {
    if (!sendFile || sending) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      setFailure(tooLarge(file.size));
      return;
    }

    setSending(true);
    setFailure(null);
    try {
      merge(await sendFile(file));
    } catch (err) {
      if (refused(err)) return;
      // The server's own ceiling, should it be lower than the one checked above.
      if (err instanceof ApiError && err.code === "FILE_TOO_LARGE") {
        setFailure(tooLarge(file.size));
        return;
      }
      console.error(err);
      setFailure("We couldn’t send the attachment. Try again.");
    } finally {
      setSending(false);
    }
  }

  /** True, and the composer gone, when the server says this thread cannot send. */
  function refused(err: unknown) {
    const reason = err instanceof ApiError ? cannotSendText(err.code) : null;
    if (reason) setBlocked(reason);
    return reason !== null;
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center gap-3 border-b border-border p-4">
        <InitialsAvatar name={contact} src={contactAvatarUrl} />
        <span title={contact} className="min-w-0 truncate font-semibold">
          {contact}
        </span>
        {badge}
        {meta ? (
          <span className="ml-auto truncate text-sm text-muted-foreground">
            {meta}
          </span>
        ) : null}
        {action ? (
          <span className={cn("shrink-0", !meta && "ml-auto")}>{action}</span>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-4">
        {messages === null ? (
          <Spinner className="mx-auto mt-4" />
        ) : messages.length === 0 ? (
          /* Nothing rendered here at all before: an empty thread and a thread
             that failed to load were the same blank panel. */
          <p
            role={loadFailed ? "alert" : undefined}
            className="mt-4 text-center text-sm text-muted-foreground"
          >
            {loadFailed
              ? "Those messages couldn't be loaded. Try again shortly."
              : "No messages yet."}
          </p>
        ) : (
          messages.map((message, index) => (
            <React.Fragment key={message.id}>
              {/* A divider only where the day turns over, so a thread sent in
                  one sitting is not sliced up by repeated headers. */}
              {isNewDay(message, messages[index - 1]) ? (
                <DayDivider label={dayLabel(message.sentAt)} />
              ) : null}
              {renderNote?.(message) ?? (
                <Bubble message={message} onDelete={remove} onReact={react} />
              )}
            </React.Fragment>
          ))
        )}
        <div ref={endRef} />
      </div>

      {blocked ? (
        <div className="shrink-0 border-t border-border p-3">
          <p className="rounded-lg bg-muted px-3 py-2.5 text-center text-sm text-muted-foreground">
            {blocked}
          </p>
          {/* A delete or a reaction can still fail on a read-only thread. */}
          {failure ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {failure}
            </p>
          ) : null}
        </div>
      ) : (
        <form onSubmit={submit} className="shrink-0 border-t border-border p-3">
          {/* One control, not three sitting next to each other: the border and
            the focus ring live on the group, so tabbing to the attach button
            or the field lights the whole composer. */}
          <div className="flex items-center gap-1 rounded-lg border border-input bg-card pr-1 pl-1 transition-[border-color] duration-150 focus-within:border-primary focus-within:ring-1 focus-within:ring-ring">
            {sendFile ? (
              <>
                <Hint label="Attach file">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={sending}
                    onClick={() => fileRef.current?.click()}
                  >
                    <Paperclip aria-hidden />
                    <span className="sr-only">Attach a file</span>
                  </Button>
                </Hint>
                <input
                  ref={fileRef}
                  type="file"
                  className="sr-only"
                  onChange={(event) => {
                    const picked = event.target.files?.[0];
                    // Cleared first: picking the same file twice in a row fires
                    // no change event otherwise, and the second send is lost.
                    event.target.value = "";
                    if (picked) attach(picked);
                  }}
                />
              </>
            ) : null}

            {/* Beside the paperclip rather than inside the field: both add
              something to the message that typing cannot, and a control that
              overlays the text would cover what is being written. */}
            <EmojiPicker
              disabled={sending}
              onPick={(emoji) => setDraft((text) => text + emoji)}
            />

            <Input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Type a message…"
              aria-label={`Message ${contact}`}
              className="h-10 border-0 bg-transparent shadow-none focus-visible:border-0 focus-visible:ring-0"
            />

            <Hint label="Send">
              <Button
                type="submit"
                size="icon-sm"
                disabled={!draft.trim() || sending}
              >
                <SendHorizontal aria-hidden />
                <span className="sr-only">Send</span>
              </Button>
            </Hint>
          </div>

          {failure ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {failure}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}

/**
 * Catalog 50.1. The limit is the server's (`MAX_UPLOAD_LABEL`), not the
 * catalog's 500 MB, which no deployment accepts.
 */
const tooLarge = (size: number) =>
  `This file is ${formatFileSize(size)}. The limit is ${MAX_UPLOAD_LABEL}.`;

/** True when this message starts a different calendar day than the one before. */
function isNewDay(message: ChatMessage, previous: ChatMessage | undefined) {
  if (!previous) return true;
  return (
    new Date(message.sentAt).toDateString() !==
    new Date(previous.sentAt).toDateString()
  );
}

function DayDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * One message. `w-fit` is the whole trick: a block bubble would stretch to the
 * full column and a two-word reply would look like a paragraph.
 *
 * A message can carry BOTH text and files, so the two are stacked rather than
 * chosen between — the old version rendered the attachment INSTEAD of the body,
 * which silently dropped whatever had been typed alongside it.
 */
function Bubble({
  message,
  onDelete,
  onReact,
}: {
  message: ChatMessage;
  onDelete: (message: ChatMessage) => void;
  onReact: (message: ChatMessage, emoji: string, file?: ChatAttachment) => void;
}) {
  const files = message.attachments;

  /*
   * A deleted message keeps its place, its side and its time, and loses
   * everything else — no text, no files, no chips, and neither action, since
   * there is nothing left to react to or delete twice. The outline instead of
   * a filled bubble is what makes it legible at a glance as an absence rather
   * than as something somebody actually sent.
   */
  if (message.deleted) {
    return (
      <div className={cn("flex", message.mine && "flex-row-reverse")}>
        <div className="flex w-fit max-w-[70%] items-end gap-2 rounded-xl border border-dashed border-border px-3 py-1.5 text-muted-foreground">
          <p className="text-sm italic">This message was deleted.</p>
          <span className="ml-auto shrink-0 text-[11px] leading-5 tabular-nums">
            {messageTime(message.sentAt)}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("group flex items-end gap-1", message.mine && "flex-row-reverse")}>
      {/* The column exists for the chips: they hang UNDER the bubble rather
          than inside it, so a reaction never reflows the text it is about, and
          `max-w` moved up here so the chip row is bounded the same way. */}
      <div
        className={cn(
          "flex max-w-[70%] flex-col gap-1",
          message.mine && "items-end",
        )}
      >
        <div
          className={cn(
            "flex w-fit flex-col gap-1 rounded-xl px-3 py-1.5",
            message.mine ? "bg-primary text-primary-foreground" : "bg-muted",
          )}
        >
          {files.map((file) => (
            <AttachmentLink
              key={file.id}
              file={file}
              mine={message.mine}
              onReact={(emoji) => onReact(message, emoji, file)}
            />
          ))}

          <div className="flex items-end gap-2">
            {/* An attachment-only message has no body. Rendering an empty
                paragraph would add a blank line under the file. */}
            {message.body ? (
              // `wrap-anywhere`, not `break-words`: only "anywhere" lowers the
              // bubble's min-content width, so an unbroken run (a long URL)
              // wraps inside the bubble instead of stretching it off the pane.
              <p className="min-w-0 text-sm wrap-anywhere">
                {/* Text stays text; only http(s) runs become links, and they
                    open outside the portal. */}
                {splitLinks(message.body).map((part, i) =>
                  "href" in part ? (
                    <a
                      key={i}
                      href={part.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2"
                    >
                      {part.text}
                    </a>
                  ) : (
                    <React.Fragment key={i}>{part.text}</React.Fragment>
                  ),
                )}
              </p>
            ) : null}
            <span
              className={cn(
                "ml-auto shrink-0 text-[11px] leading-5 tabular-nums",
                message.mine
                  ? "text-primary-foreground/70"
                  : "text-muted-foreground",
              )}
            >
              {messageTime(message.sentAt)}
            </span>
          </div>
        </div>

        <ReactionChips
          reactions={message.reactions}
          onToggle={(emoji) => onReact(message, emoji)}
          label="this message"
        />
      </div>

      {/* Beside the bubble and revealed on hover, the way the delete already
          was. `self-end` keeps both pinned to the bubble's last line rather
          than floating beside a chip row that may not be there. */}
      <div className="flex items-center gap-0.5 self-end pb-0.5">
        <ReactionPicker onPick={(emoji) => onReact(message, emoji)} />

        {/* Only your own. The server refuses anything else outright; this just
            declines to offer a control that would always fail. */}
        {message.mine ? (
          <button
            type="button"
            onClick={() => onDelete(message)}
            aria-label="Delete this message"
            className={cn(ACTION_BUTTON, "hover:text-destructive")}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The hover-revealed controls beside a bubble.
 *
 * `data-[state=open]` is not decoration: the reaction popover's trigger is one
 * of these, and without it the button it is anchored to fades out the moment
 * the pointer moves into the popover — leaving a menu floating beside nothing.
 */
const ACTION_BUTTON =
  "rounded-md p-1 text-muted-foreground transition-opacity duration-150 " +
  // SHOWN BY DEFAULT, hidden only where hovering is possible. A pointer that
  // cannot hover has no way to reveal these at all: on a phone or a tablet the
  // react and delete controls simply did not exist, and the feature read as
  // missing rather than as hidden. `@media (hover: hover)` is the test for a
  // real pointer, so the quiet version survives on a desktop and the controls
  // stay reachable everywhere else.
  "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 " +
  "focus-visible:opacity-100 data-[state=open]:opacity-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30";

/**
 * The chips under a message, or under one of its files.
 *
 * SHARED BY BOTH, because a reaction on a spreadsheet and a reaction on the
 * sentence above it are the same control over two targets — a second copy of
 * this markup would be where the two quietly drift apart.
 *
 * `onSurface` is the contrast switch, not a style preference. A message's chips
 * hang UNDER the bubble on the page background, where card colors read
 * correctly. A file's chips sit INSIDE the bubble, which for the viewer's own
 * messages is `bg-primary` — card-on-primary there is invisible, so those are
 * drawn from the bubble's own foreground instead.
 *
 * Renders nothing at all when there are no reactions: an empty flex row still
 * takes its parent's `gap`, which would leave a stray line of space under every
 * message in the thread.
 */
function ReactionChips({
  reactions,
  onToggle,
  label,
  onSurface = false,
}: {
  reactions: MessageReaction[];
  onToggle: (emoji: string) => void;
  /** What the chips are attached to, for the screen-reader name. */
  label: string;
  onSurface?: boolean;
}) {
  if (!reactions.length) return null;

  return (
    <div className="flex flex-wrap gap-1">
      {reactions.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          onClick={() => onToggle(reaction.emoji)}
          /* The name a screen reader reads is the emoji itself, which it
             announces by its CLDR name ("thumbs up"), plus the count.
             `aria-pressed` is what says the viewer is one of them — without it
             the filled and hollow chips sound identical. */
          aria-pressed={reaction.mine}
          className={cn(
            "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs leading-none tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
            onSurface
              ? reaction.mine
                ? "border-current bg-current/15 text-current"
                : "border-current/30 text-current/70 hover:bg-current/10"
              : reaction.mine
                ? "border-primary bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground hover:bg-muted",
          )}
        >
          <span className="text-sm leading-none" aria-hidden>
            {reaction.emoji}
          </span>
          <span className="sr-only">{`${reaction.emoji} on ${label},`}</span>
          {reaction.count}
        </button>
      ))}
    </div>
  );
}

/**
 * The six reactions, on one message.
 *
 * CONTROLLED, unlike the composer's picker, and the difference is what each is
 * for: reacting is one decision and the popover should get out of the way once
 * it is made, whereas someone decorating a sentence often wants three emoji and
 * should not have to reopen the grid twice.
 */
function ReactionPicker({
  onPick,
  label = "this message",
  className,
}: {
  onPick: (emoji: string) => void;
  /** What is being reacted to, for the trigger's accessible name. */
  label?: string;
  /** Overrides the hover-revealed styling for a trigger that lives in a bubble. */
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`React to ${label}`}
          className={className ?? ACTION_BUTTON}
        >
          <SmilePlus className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-auto flex-row gap-0.5 p-1">
        {REACTIONS.map(({ emoji, label }) => (
          <button
            key={emoji}
            type="button"
            aria-label={label}
            onClick={() => {
              onPick(emoji);
              setOpen(false);
            }}
            className="rounded-md p-1 text-lg leading-none transition-transform hover:scale-125 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
          >
            <span aria-hidden>{emoji}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The composer's emoji grid.
 *
 * UNCONTROLLED — it stays open after a pick, so a run of emoji costs one click
 * each rather than one click plus one reopen. Dismissal is Escape or a click
 * outside, which Radix already handles and which is what every other popover on
 * this app does.
 */
function EmojiPicker({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (emoji: string) => void;
}) {
  return (
    <Popover>
      <Hint label="Emoji">
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" disabled={disabled}>
            <Smile aria-hidden />
            <span className="sr-only">Insert an emoji</span>
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="start" className="w-auto p-2">
        {/* Six wide and scrolling. Ninety-six at six across is sixteen rows,
            which is taller than a popover should be — so the box is capped and
            the list scrolls inside it. The cap is in rem rather than rows so it
            does not need revisiting every time the set changes size. */}
        <div className="grid max-h-64 grid-cols-6 gap-0.5 overflow-y-auto">
          {COMPOSER_EMOJI.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              /* text-2xl is 24px against the 18px of text-lg — the +33% step
                 Tailwind actually has, rather than an arbitrary 23.4px. */
              className="rounded-md p-1 text-2xl leading-none hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * An attachment, as a file card inside the bubble.
 *
 * A CARD RATHER THAN A LINE OF TEXT. It used to render as an underlined file
 * name that opened a new tab, which read as a link in the middle of a sentence
 * and left the reader in a downloads folder to find out what they had been
 * sent. The same extension chip the document lists use, the size under the
 * name, and the name itself opening the same preview dialog — so a file looks
 * and behaves the same whether it arrived in chat or in Documents.
 *
 * `useCallback` on the source, not an inline arrow: the dialog mints the URL
 * when it opens, and this thread re-renders on every arriving message.
 */
function AttachmentLink({
  file,
  mine,
  onReact,
}: {
  file: ChatAttachment;
  mine: boolean;
  onReact: (emoji: string) => void;
}) {
  /*
   * There is no URL to put in an `href` until one is asked for: the bytes are
   * in a private bucket and the link is signed for about a minute. One minted
   * when the thread rendered would be dead before a reader scrolled to it.
   */
  const href = React.useCallback(
    () => chatApi.downloadUrl(file.id),
    [file.id],
  );

  const muted = mine ? "text-primary-foreground/70" : "text-muted-foreground";

  return (
    /* `group/file` and not the bare `group` the bubble already uses: nesting an
       unnamed group makes `group-hover` resolve to the nearest one, so every
       file's picker would appear whenever the message was hovered. */
    <div className="group/file flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1">
        {/* On your own bubble the card is a wash of the bubble's own text
            color, so the text keeps inheriting it. A `bg-background` card
            there would put primary-foreground text on white. */}
        <div
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5",
            mine ? "bg-primary-foreground/15" : "bg-background",
          )}
        >
          <PreviewDialog name={file.name} href={href} size={file.size}>
            <button
              type="button"
              aria-label={`Preview ${file.name}`}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
            >
              <FileChip name={file.name} />
              <span className="min-w-0">
                <span
                  // Truncated to the bubble; hover gives the name back whole.
                  title={file.name}
                  className="block truncate text-sm font-medium underline-offset-4 group-hover/file:underline"
                >
                  {file.name}
                </span>
                <span className={cn("block text-xs tabular-nums", muted)}>
                  {formatFileSize(file.size)}
                </span>
              </span>
            </button>
          </PreviewDialog>

          {/* Beside the preview, not inside it: the common case for a file
              somebody sent you is to keep it, and that should not cost a
              dialog. */}
          <button
            type="button"
            onClick={() => saveFile(file.name, href)}
            aria-label={`Download ${file.name}`}
            className={cn(
              "shrink-0 rounded-md p-1.5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
              mine
                ? "text-primary-foreground/70 hover:text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Download className="size-4" aria-hidden />
          </button>
        </div>

        {/* Hidden until the file is hovered or the trigger itself is focused.
            `focus-within` is what keeps it reachable by keyboard — hover alone
            would make the control exist only for a mouse. */}
        <ReactionPicker
          onPick={onReact}
          label={file.name}
          className="shrink-0 rounded-md p-1 transition-opacity opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/file:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 group-focus-within/file:opacity-100"
        />
      </div>

      {/* On the bubble's own surface, so the chips take their color from it
          rather than from the page — see `onSurface`. */}
      <ReactionChips
        reactions={file.reactions}
        onToggle={onReact}
        label={file.name}
        onSurface
      />
    </div>
  );
}
