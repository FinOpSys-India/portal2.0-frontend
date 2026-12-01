"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Video } from "lucide-react";

import { EditMeetingRequest } from "@/components/portal/edit-meeting-request";
import { useTimeZone } from "@/components/portal/use-time-zone";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http";
import {
  answerable,
  counterpart,
  formatWhen,
  lapsed,
  meetingNote,
  meetingsApi,
  noteTarget,
  type Meeting,
  type MeetingEvent,
} from "@/lib/meetings";

type Viewer = "manager" | "customer";

/** What a refused call tells the reader. */
function problem(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 404) {
    return "Meetings aren’t available yet. Try again once the server supports them.";
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Where a fresh meeting starts from, carrying what the old one said. */
export function againHref(m: Meeting, viewer: Viewer): string {
  const q = new URLSearchParams({ title: m.title });
  if (m.description) q.set("description", m.description);
  if (viewer === "customer") {
    return `/customer/${encodeURIComponent(m.companyId)}/meetings/new?${q}`;
  }
  q.set("company", m.companyId);
  q.set("with", String(counterpart(m).userId));
  return `/manager/meetings/new?${q}`;
}

/**
 * The buttons a meeting offers this reader, and nothing the API would refuse.
 *
 * Which ones show comes from the meeting's own flags (`canEdit`, `canCancel`,
 * `canRespond`); the role only picks the wording. Each answer the API accepts
 * leaves a note in the chat between the two people, and a note that fails to
 * send never undoes the meeting — it says so and stops.
 */
export function MeetingActions({
  meeting,
  viewer,
  layout,
  onDone,
}: {
  meeting: Meeting;
  viewer: Viewer;
  /** "row" on the Meetings page, "card" in chat and the calendar's details. */
  layout: "row" | "card";
  /** Told the meeting as the API now has it, after the note. */
  onDone?: (updated: Meeting) => void;
}) {
  const router = useRouter();
  const timeZone = useTimeZone();
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState<
    null | "decline" | "cancel" | "withdraw" | "refuse" | "unask" | "keepTime"
  >(null);
  const [reason, setReason] = React.useState("");
  const [editing, setEditing] = React.useState(false);
  const [rescheduling, setRescheduling] = React.useState(false);

  const m = meeting;
  const manager = viewer === "manager";
  // The customer answers an invitation until the meeting starts; after that
  // the meeting is simply on, and Join is what's left.
  const canAnswer = m.canRespond && answerable(m);
  const live = m.status === "SCHEDULED";
  const size = "sm";

  async function act(
    call: () => Promise<Meeting>,
    event: MeetingEvent,
    done: string,
    after?: (updated: Meeting) => void,
    // The note's reason, when it comes from a dialog other than this one's.
    why: string = reason,
  ) {
    setBusy(true);
    try {
      const updated = await call();
      // The meeting has changed whatever happens next; a lost note is said, not thrown.
      await meetingsApi
        .sendNote(
          noteTarget(updated, viewer),
          meetingNote(updated, event, timeZone, why),
        )
        .catch(() =>
          toast.error("The meeting is saved, but the chat note wasn't sent."),
        );
      toast.success(done);
      setAsking(null);
      setReason("");
      onDone?.(updated);
      if (after) after(updated);
      else router.refresh();
    } catch (err) {
      toast.error(problem(err, "That didn’t go through. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const buttons: React.ReactNode[] = [];

  // Join, once there is a meeting to join and nothing left to answer.
  if (live && m.joinUrl && !canAnswer) {
    buttons.push(
      <Button key="join" asChild size={size} variant={layout === "card" ? "default" : "outline"}>
        <a href={m.joinUrl} target="_blank" rel="noopener noreferrer">
          <Video aria-hidden />
          Join Meeting
        </a>
      </Button>,
    );
  }

  const expired = lapsed(m);

  if (manager && m.status === "REQUESTED" && m.canEdit && !expired) {
    buttons.push(
      <Button
        key="accept"
        size={size}
        disabled={busy}
        onClick={() => act(() => meetingsApi.accept(m), "accepted", "Meeting accepted.")}
      >
        Accept
      </Button>,
    );
  }
  if (manager && m.status === "REQUESTED" && m.canCancel) {
    buttons.push(
      <Button key="decline" size={size} variant="secondary" disabled={busy} onClick={() => setAsking("decline")}>
        Decline
      </Button>,
    );
  }
  if (manager && live && m.canCancel) {
    buttons.push(
      <Button key="cancel" size={size} variant="ghost" disabled={busy} onClick={() => setAsking("cancel")}>
        Cancel Meeting
      </Button>,
    );
  }

  if (!manager && canAnswer) {
    buttons.push(
      <Button
        key="accept"
        size={size}
        disabled={busy}
        onClick={() =>
          act(() => meetingsApi.respond(m, "ACCEPTED"), "accepted", "Invitation accepted.")
        }
      >
        Accept
      </Button>,
      <Button key="refuse" size={size} variant="secondary" disabled={busy} onClick={() => setAsking("refuse")}>
        Decline
      </Button>,
    );
  }
  // Their own request, until the manager answers it (the server says via canEdit).
  if (!manager && m.status === "REQUESTED" && m.canEdit && !expired) {
    buttons.push(
      <Button key="edit" size={size} variant="outline" disabled={busy} onClick={() => setEditing(true)}>
        Edit
      </Button>,
    );
  }
  if (!manager && m.status === "REQUESTED" && m.canCancel && !expired) {
    buttons.push(
      <Button key="withdraw" size={size} variant="ghost" disabled={busy} onClick={() => setAsking("withdraw")}>
        Withdraw Request
      </Button>,
    );
  }
  // Reschedule (Dec 1): the client asks, the manager answers; the meeting
  // stays at its time until then. The flags come from the API.
  if (manager && m.canAnswerReschedule) {
    buttons.push(
      <Button
        key="accept-time"
        size={size}
        disabled={busy}
        onClick={() =>
          act(() => meetingsApi.acceptReschedule(m), "rescheduled", "Meeting moved to the new time.")
        }
      >
        Accept New Time
      </Button>,
      <Button key="keep-time" size={size} variant="secondary" disabled={busy} onClick={() => setAsking("keepTime")}>
        Keep Current Time
      </Button>,
    );
  }
  if (!manager && m.canRequestReschedule && answerable(m)) {
    buttons.push(
      <Button key="reschedule" size={size} variant="outline" disabled={busy} onClick={() => setRescheduling(true)}>
        Reschedule
      </Button>,
    );
  }
  if (!manager && m.canWithdrawReschedule) {
    buttons.push(
      <Button key="unask" size={size} variant="ghost" disabled={busy} onClick={() => setAsking("unask")}>
        Withdraw New Time
      </Button>,
    );
  }
  if (!manager && m.status === "CANCELLED") {
    buttons.push(
      <Button key="again" asChild size={size} variant="outline">
        <Link href={againHref(m, viewer)}>Request Another Time</Link>
      </Button>,
    );
  }

  const when = formatWhen(m.startAt, m.endAt, timeZone);
  const other = manager ? counterpart(m).name : m.organizer.name;
  const confirm = {
    decline: {
      title: "Decline This Request?",
      body: `${m.title} · ${when}. ${other} is told by email and in chat.`,
      keep: "Keep Request",
      go: "Decline",
      withReason: true,
      run: () => act(() => meetingsApi.cancel(m, reason), "declined", "Request declined."),
    },
    cancel: {
      title: "Cancel This Meeting?",
      body: `${m.title} · ${when}. ${other} is told in chat${m.teams ? " and by Outlook" : ""}. To move it, cancel it and schedule a new one.`,
      keep: "Keep Meeting",
      go: "Cancel Meeting",
      withReason: true,
      run: () => act(() => meetingsApi.cancel(m, reason), "canceled", "Meeting canceled."),
    },
    withdraw: {
      title: "Withdraw Your Request?",
      body: `${m.title} · ${when}. ${other} is told in chat.`,
      keep: "Keep Request",
      go: "Withdraw",
      withReason: false,
      run: () => act(() => meetingsApi.cancel(m), "withdrawn", "Request withdrawn."),
    },
    unask: {
      title: "Withdraw Your New Time Request?",
      body: `${m.title} stays at ${when}. ${other} is told in chat.`,
      keep: "Keep Request",
      go: "Withdraw",
      withReason: false,
      run: () =>
        act(() => meetingsApi.withdrawReschedule(m), "rescheduleWithdrawn", "New time request withdrawn."),
    },
    keepTime: {
      title: "Keep the Current Time?",
      body: `${m.title} stays at ${when}. ${counterpart(m).name} is told by email and in chat.`,
      keep: "Go Back",
      go: "Keep Current Time",
      withReason: true,
      run: () =>
        act(() => meetingsApi.declineReschedule(m, reason), "rescheduleDeclined", "Kept the current time."),
    },
    refuse: {
      title: "Decline This Invitation?",
      body: `${m.title} · ${when}. ${other} is told in chat and can schedule another time.`,
      keep: "Keep Invitation",
      go: "Decline",
      withReason: true,
      run: () =>
        act(() => meetingsApi.respond(m, "DECLINED", reason), "declined", "Invitation declined."),
    },
  } as const;
  const open = asking ? confirm[asking] : null;

  if (!buttons.length) return null;

  const asked = m.reschedule;

  return (
    <>
      {asked ? (
        <p className="w-full basis-full rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-sm text-[#92400e]">
          {m.canWithdrawReschedule ? "You asked" : `${asked.by || "The client"} asked`} to move this meeting to{" "}
          <span className="font-semibold">{formatWhen(asked.startAt, asked.endAt, timeZone)}</span>
          {asked.reason ? ` · ${asked.reason}` : ""}.{" "}
          {m.canAnswerReschedule
            ? "Accept to move it, or keep the current time."
            : "It stays at the current time until the accounting manager accepts."}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">{buttons}</div>

      {!manager && m.canEdit ? (
        <EditMeetingRequest
          meeting={m}
          open={editing}
          busy={busy}
          onOpenChange={setEditing}
          onSubmit={(changes) =>
            act(() => meetingsApi.edit(m, changes), "updated", "Request updated.", () => {
              setEditing(false);
              router.refresh();
            })
          }
        />
      ) : null}

      {!manager && m.canRequestReschedule ? (
        <EditMeetingRequest
          reschedule
          meeting={m}
          open={rescheduling}
          busy={busy}
          onOpenChange={setRescheduling}
          onSubmit={(changes, why) =>
            act(
              () => meetingsApi.requestReschedule(m, changes.startAt!, why),
              "reschedule",
              "New time requested.",
              () => {
                setRescheduling(false);
                router.refresh();
              },
              why,
            )
          }
        />
      ) : null}

      <Dialog open={!!open} onOpenChange={(next) => !busy && !next && setAsking(null)}>
        {open ? (
          <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
            <DialogHeader>
              <DialogTitle>{open.title}</DialogTitle>
              <DialogDescription>{open.body}</DialogDescription>
            </DialogHeader>
            {open.withReason ? (
              <div className="grid grid-cols-1 gap-2">
                <Label htmlFor={`reason-${m.id}`}>
                  Reason <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id={`reason-${m.id}`}
                  value={reason}
                  maxLength={1000}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="For example, not available that day"
                />
              </div>
            ) : null}
            <DialogFooter className="flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setAsking(null)}>
                {open.keep}
              </Button>
              {asking === "cancel" ? (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    act(
                      () => meetingsApi.cancel(m, reason),
                      "canceled",
                      "Meeting canceled.",
                      () => router.push(againHref(m, viewer)),
                    )
                  }
                >
                  Cancel and Schedule New
                </Button>
              ) : null}
              <Button variant="destructive" disabled={busy} onClick={open.run}>
                {open.go}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
