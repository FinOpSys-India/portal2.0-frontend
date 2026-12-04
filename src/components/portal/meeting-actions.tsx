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
  managerName,
  meetingNote,
  meetingsApi,
  meetingsOff,
  noteTarget,
  type Meeting,
  type MeetingEvent,
} from "@/lib/meetings";

type Viewer = "manager" | "customer";

/** What one action says: done, done without its chat note, and refused. */
interface Copy {
  done: string;
  noNote: string;
  failure: (err: unknown) => string;
}

/**
 * An action's refusal: the backend's codes it names, "unavailable" when
 * meetings are off, else the action's own fallback.
 */
function failure(fallback: string, codes: Record<string, string> = {}) {
  return (err: unknown): string => {
    if (err instanceof ApiError && err.code && codes[err.code]) return codes[err.code];
    if (meetingsOff(err)) return "Meeting actions are currently unavailable.";
    console.error(err);
    return fallback;
  };
}

const NOT_CONNECTED = "Connect your Microsoft account from the Meetings page before scheduling.";
const ALREADY_CANCELED = "This meeting was already canceled.";
const NO_REQUEST = "This meeting has no pending reschedule request.";

const MANAGER = {
  accept: {
    done: "Meeting accepted.",
    noNote: "We accepted the meeting but couldn’t send the chat notification.",
    // Accepting creates the Teams meeting, so it needs Microsoft too.
    failure: failure("We couldn’t accept the meeting. Try again.", {
      MICROSOFT_NOT_CONNECTED: NOT_CONNECTED,
      MICROSOFT_RECONNECT_REQUIRED: NOT_CONNECTED,
    }),
  },
  decline: {
    done: "Meeting request declined.",
    noNote: "We declined the request but couldn’t send the chat notification.",
    failure: failure("We couldn’t decline the request. Try again.", {
      MEETING_ALREADY_CANCELLED: ALREADY_CANCELED,
    }),
  },
  cancel: {
    done: "Meeting canceled.",
    noNote: "We canceled the meeting but couldn’t send the chat notification.",
    failure: failure("We couldn’t cancel the meeting. Try again.", {
      MEETING_ALREADY_COMPLETED: "This meeting is complete and can’t be canceled.",
      MEETING_ALREADY_CANCELLED: ALREADY_CANCELED,
    }),
  },
  acceptTime: {
    done: "Meeting rescheduled.",
    noNote: "We rescheduled the meeting but couldn’t send the chat notification.",
    failure: failure("We couldn’t reschedule the meeting. Try again.", {
      RESCHEDULE_TIME_PASSED: "The requested time has passed. Decline the request or choose a new time.",
      NO_RESCHEDULE_REQUEST: NO_REQUEST,
    }),
  },
  keepTime: {
    done: "The meeting will stay at its current time.",
    noNote: "We kept the current time but couldn’t send the chat notification.",
    failure: failure("We couldn’t respond to the request. Try again.", {
      NO_RESCHEDULE_REQUEST: NO_REQUEST,
    }),
  },
} satisfies Record<string, Copy>;

const CLIENT = {
  edit: {
    done: "Meeting request updated.",
    noNote: "We updated the request but couldn’t send the chat notification.",
    failure: failure("We couldn’t update the meeting request. Try again."),
  },
  withdraw: {
    done: "Meeting request withdrawn.",
    noNote: "We withdrew the request but couldn’t send the chat notification.",
    failure: failure("We couldn’t withdraw the meeting request. Try again."),
  },
  reschedule: {
    done: "Reschedule request sent.",
    noNote: "We saved your reschedule request but couldn’t send the chat notification.",
    failure: failure("We couldn’t send your reschedule request. Try again.", {
      RESCHEDULE_ALREADY_REQUESTED:
        "A reschedule request is already waiting for your accounting manager’s response.",
    }),
  },
  unask: {
    done: "Reschedule request withdrawn.",
    noNote: "We withdrew your reschedule request but couldn’t send the chat notification.",
    failure: failure("We couldn’t withdraw your reschedule request. Try again."),
  },
  // The respond call isn't deployed yet (backend list #13): until then these
  // refuse with a 404, which reads as "unavailable".
  accept: {
    done: "Meeting invitation accepted.",
    noNote: "We accepted the invitation but couldn’t send the chat notification.",
    failure: failure("We couldn’t accept the invitation. Try again."),
  },
  decline: {
    done: "Meeting invitation declined.",
    noNote: "We declined the invitation but couldn’t send the chat notification.",
    failure: failure("We couldn’t decline the invitation. Try again."),
  },
} satisfies Record<string, Copy>;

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
    copy: Copy,
    after?: (updated: Meeting) => void,
    // The note's reason, when it comes from a dialog other than this one's.
    why: string = reason,
  ) {
    setBusy(true);
    try {
      const updated = await call();
      // The meeting has changed whatever happens next; a lost note is said, not thrown.
      // The note is this screen's own send (the backend posts nothing to chat).
      const noted = await meetingsApi
        .sendNote(
          noteTarget(updated, viewer),
          meetingNote(updated, event, timeZone, why),
        )
        .then(
          () => true,
          (err) => {
            console.error(err);
            return false;
          },
        );
      if (noted) toast.success(copy.done);
      else toast.error(copy.noNote);
      setAsking(null);
      setReason("");
      onDone?.(updated);
      if (after) after(updated);
      else router.refresh();
    } catch (err) {
      toast.error(copy.failure(err));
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
          Join meeting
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
        onClick={() => act(() => meetingsApi.accept(m), "accepted", MANAGER.accept)}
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
        Cancel meeting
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
          act(() => meetingsApi.respond(m, "ACCEPTED"), "accepted", CLIENT.accept)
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
        Withdraw request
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
          act(() => meetingsApi.acceptReschedule(m), "rescheduled", MANAGER.acceptTime)
        }
      >
        Accept new time
      </Button>,
      <Button key="keep-time" size={size} variant="secondary" disabled={busy} onClick={() => setAsking("keepTime")}>
        Keep current time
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
        Withdraw new time
      </Button>,
    );
  }
  if (!manager && m.status === "CANCELLED") {
    buttons.push(
      <Button key="again" asChild size={size} variant="outline">
        <Link href={againHref(m, viewer)}>Request another time</Link>
      </Button>,
    );
  }

  const when = formatWhen(m.startAt, m.endAt, timeZone);
  const other = manager ? counterpart(m).name : managerName(m);
  const unavailableDay = "For example, I’m unavailable that day.";
  const confirm = {
    decline: {
      title: "Decline this meeting request?",
      body: `${m.title} · ${when}. We’ll notify ${other} by email and in chat.`,
      keep: "Keep request",
      go: "Decline request",
      withReason: true,
      placeholder: unavailableDay,
      run: () => act(() => meetingsApi.cancel(m, reason), "declined", MANAGER.decline),
    },
    cancel: {
      title: "Cancel this meeting?",
      body: `${m.title} · ${when}. ${m.teams ? `We’ll notify ${other} in chat and through Outlook.` : `We’ll notify ${other} in chat.`} To change the time, cancel this meeting and schedule a new one.`,
      keep: "Keep meeting",
      go: "Cancel meeting",
      withReason: true,
      placeholder: unavailableDay,
      run: () => act(() => meetingsApi.cancel(m, reason), "canceled", MANAGER.cancel),
    },
    withdraw: {
      title: "Withdraw your meeting request?",
      body: `${m.title} · ${when}. We’ll notify ${other} in chat.`,
      keep: "Keep request",
      go: "Withdraw request",
      withReason: false,
      placeholder: "",
      run: () => act(() => meetingsApi.cancel(m), "withdrawn", CLIENT.withdraw),
    },
    unask: {
      title: "Withdraw your reschedule request?",
      body: `${m.title} will stay at ${when}. We’ll notify ${other} in chat.`,
      keep: "Keep request",
      go: "Withdraw request",
      withReason: false,
      placeholder: "",
      run: () => act(() => meetingsApi.withdrawReschedule(m), "rescheduleWithdrawn", CLIENT.unask),
    },
    keepTime: {
      title: "Keep the current meeting time?",
      body: `${m.title} will stay at ${when}. We’ll notify ${counterpart(m).name} by email and in chat.`,
      keep: "Go back",
      go: "Keep current time",
      withReason: true,
      placeholder: "For example, I’m unavailable at the requested time.",
      run: () =>
        act(() => meetingsApi.declineReschedule(m, reason), "rescheduleDeclined", MANAGER.keepTime),
    },
    refuse: {
      title: "Decline this meeting invitation?",
      body: `${m.title} · ${when}. We’ll notify ${other} in chat so they can schedule another time.`,
      keep: "Keep invitation",
      go: "Decline invitation",
      withReason: true,
      placeholder: unavailableDay,
      run: () => act(() => meetingsApi.respond(m, "DECLINED", reason), "declined", CLIENT.decline),
    },
  } as const;
  const open = asking ? confirm[asking] : null;

  if (!buttons.length) return null;

  const asked = m.reschedule;

  return (
    <>
      {asked ? (
        <p className="w-full basis-full rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-sm break-words text-[#92400e]">
          {m.canWithdrawReschedule ? "You" : asked.by || counterpart(m).name} requested{" "}
          <span className="font-semibold">{formatWhen(asked.startAt, asked.endAt, timeZone)}</span>.{" "}
          {manager
            ? "Accept the request to move the meeting, or keep the current time."
            : "The meeting will stay at its current time until your accounting manager accepts."}
          {asked.reason ? <span className="block">Reason: {asked.reason}</span> : null}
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
            act(() => meetingsApi.edit(m, changes), "updated", CLIENT.edit, () => {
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
              CLIENT.reschedule,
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
          <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl" showCloseButton={!busy}>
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
                  placeholder={open.placeholder}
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
                      MANAGER.cancel,
                      () => router.push(againHref(m, viewer)),
                    )
                  }
                >
                  Cancel and schedule a new meeting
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
