"use client";

import * as React from "react";
import { format, startOfToday } from "date-fns";

import { useTimeZone } from "@/components/portal/use-time-zone";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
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
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  formatClock,
  formatWhen,
  managerName,
  meetingsApi,
  type Meeting,
  type MeetingChanges,
} from "@/lib/meetings";
import { cn } from "@/lib/utils";

type Slot = { startAt: string; endAt: string };

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Edit Request (Dec 1): the customer changes their own request while the
 * manager hasn't answered it — the title, the note, or the time, picked from
 * the manager's free slots as on the booking page. Leaving the day unpicked
 * keeps the time.
 *
 * With `reschedule`, the same picker asks to move a SCHEDULED meeting instead:
 * a new time is required, the title and note aren't editable, and an optional
 * reason goes with the ask. The meeting stays put until the manager accepts.
 */
export function EditMeetingRequest({
  meeting,
  open,
  busy,
  onOpenChange,
  onSubmit,
  reschedule = false,
}: {
  meeting: Meeting;
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  /** The changes; with `reschedule`, `startAt` and the reason. */
  onSubmit: (changes: MeetingChanges, reason?: string) => void;
  reschedule?: boolean;
}) {
  const timeZone = useTimeZone();
  const [title, setTitle] = React.useState(meeting.title);
  const [description, setDescription] = React.useState(meeting.description);
  const [date, setDate] = React.useState<Date | undefined>();
  const [slot, setSlot] = React.useState<Slot | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  // "Enter a title." belongs to the Title field, not the dialog's alert.
  const [titleError, setTitleError] = React.useState(false);
  const titleInput = React.useRef<HTMLInputElement>(null);
  const [reason, setReason] = React.useState("");
  const day = date ? format(date, "yyyy-MM-dd") : "";

  // The day's free times, read once per day picked.
  const [answer, setAnswer] = React.useState<{ day: string; slots: Slot[] | null } | null>(null);
  React.useEffect(() => {
    if (!open || !day) return;
    let live = true;
    meetingsApi.availability(meeting.companyId, day, meeting.durationMinutes).then(
      (found) => live && setAnswer({ day, slots: found }),
      () => live && setAnswer({ day, slots: null }),
    );
    return () => {
      live = false;
    };
  }, [open, day, meeting.companyId, meeting.durationMinutes]);
  const current = answer?.day === day ? answer : null;
  const slots = current?.slots?.filter((s) => s.startAt !== meeting.startAt) ?? null;

  function close(next: boolean) {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setTitle(meeting.title);
      setDescription(meeting.description);
      setDate(undefined);
      setSlot(null);
      setProblem(null);
      setTitleError(false);
      setReason("");
    }
  }

  function save() {
    if (reschedule) {
      if (!slot) return setProblem("Select a date and an available time.");
      setProblem(null);
      return onSubmit({ startAt: slot.startAt }, reason);
    }
    const changes: MeetingChanges = {};
    if (title.trim() !== meeting.title) changes.title = title.trim();
    if (description.trim() !== meeting.description) changes.description = description.trim();
    if (slot) changes.startAt = slot.startAt;
    if (!title.trim()) {
      setProblem(null);
      setTitleError(true);
      titleInput.current?.focus();
      return;
    }
    setTitleError(false);
    if (date && !slot) return setProblem("Select an available time for this date or clear the date to keep the current time.");
    if (!Object.keys(changes).length) return setProblem("Make a change before saving.");
    setProblem(null);
    onSubmit(changes);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{reschedule ? "Request a new meeting time" : "Edit meeting request"}</DialogTitle>
          <DialogDescription>
            Current time: {formatWhen(meeting.startAt, meeting.endAt, timeZone)}.{" "}
            {reschedule
              ? `The meeting will stay at this time until ${managerName(meeting)} accepts your request.`
              : `${upperFirst(managerName(meeting))} will see your changes before responding.`}
          </DialogDescription>
        </DialogHeader>

        {reschedule ? null : (
          <>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor={`edit-title-${meeting.id}`}>Title</Label>
              <Input
                ref={titleInput}
                id={`edit-title-${meeting.id}`}
                value={title}
                maxLength={200}
                aria-invalid={titleError || undefined}
                aria-describedby={titleError ? `edit-title-error-${meeting.id}` : undefined}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (e.target.value.trim()) setTitleError(false);
                }}
              />
              {titleError ? (
                <p id={`edit-title-error-${meeting.id}`} className="text-sm text-destructive">
                  Enter a title.
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-2">
              <Label htmlFor={`edit-description-${meeting.id}`}>
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id={`edit-description-${meeting.id}`}
                value={description}
                maxLength={2000}
                rows={2}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </>
        )}

        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
          <legend className="mb-2 text-sm font-medium">
            New time{" "}
            {reschedule ? null : <span className="font-normal text-muted-foreground">(optional)</span>}
          </legend>
          <Calendar
            mode="single"
            selected={date}
            onSelect={(next) => {
              setDate(next);
              setSlot(null);
            }}
            disabled={[{ before: startOfToday() }, { dayOfWeek: [0, 6] }]}
            className="mx-auto bg-transparent p-0"
          />
          <section aria-labelledby={`edit-times-${meeting.id}`} className="flex min-w-0 flex-col gap-2">
            <h3 id={`edit-times-${meeting.id}`} className="text-sm font-semibold">
              {date ? format(date, "EEE, MMM d") : "Times"}
            </h3>
            {!date ? (
              <p className="text-sm text-muted-foreground">Select a date to see available times.</p>
            ) : !current ? (
              <Spinner className="mx-auto mt-4" />
            ) : slots === null ? (
              <p className="text-sm text-muted-foreground">The free times couldn’t be loaded. Try another day.</p>
            ) : slots.length === 0 ? (
              <p className="text-sm text-muted-foreground">No free times on this day. Pick another day.</p>
            ) : (
              <div role="group" aria-label="Free times" className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto">
                {slots.map((s) => {
                  const on = slot?.startAt === s.startAt;
                  return (
                    <button
                      key={s.startAt}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSlot(s)}
                      className={cn(
                        "h-10 rounded-lg border border-primary text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
                        on ? "bg-primary text-primary-foreground" : "bg-card text-primary hover:bg-primary/5",
                      )}
                    >
                      {formatClock(s.startAt, timeZone, true)}
                    </button>
                  );
                })}
              </div>
            )}
            {date && !reschedule ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => {
                  setDate(undefined);
                  setSlot(null);
                }}
              >
                Keep current time
              </Button>
            ) : null}
          </section>
        </fieldset>

        {reschedule ? (
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor={`reschedule-reason-${meeting.id}`}>
              Reason <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`reschedule-reason-${meeting.id}`}
              value={reason}
              maxLength={1000}
              rows={2}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example, I have a scheduling conflict."
            />
          </div>
        ) : null}

        {problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        ) : null}

        <DialogFooter className="sm:grid sm:grid-cols-2">
          <Button variant="outline" disabled={busy} onClick={() => close(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={save}>
            {busy ? <Spinner className="size-4" /> : null}
            {reschedule ? "Send request" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
