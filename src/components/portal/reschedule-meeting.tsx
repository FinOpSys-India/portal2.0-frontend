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
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatWhen, meetingsApi, type Meeting } from "@/lib/meetings";
import { cn } from "@/lib/utils";

type Slot = { startAt: string; endAt: string };

/**
 * Request New Time (Dec 1): the customer picks another of the manager's free
 * slots, the same ones the booking page offers, and the manager accepts or
 * keeps the original. The meeting stays where it is until then.
 */
export function RescheduleDialog({
  meeting,
  open,
  busy,
  onOpenChange,
  onSubmit,
}: {
  meeting: Meeting;
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (startAt: string, note: string) => void;
}) {
  const timeZone = useTimeZone();
  const [date, setDate] = React.useState<Date | undefined>();
  const [slot, setSlot] = React.useState<Slot | null>(null);
  const [note, setNote] = React.useState("");
  const [missing, setMissing] = React.useState(false);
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
  // The meeting's own slot is no new time.
  const slots = current?.slots?.filter((s) => s.startAt !== meeting.startAt) ?? null;

  function close(next: boolean) {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setDate(undefined);
      setSlot(null);
      setNote("");
      setMissing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-2xl" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Request New Time</DialogTitle>
          <DialogDescription>
            {meeting.title} · now {formatWhen(meeting.startAt, meeting.endAt, timeZone)}.{" "}
            {meeting.organizer.name} accepts the new time or keeps this one.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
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

          <section aria-labelledby="reschedule-times" className="flex min-w-0 flex-col gap-2">
            <h3 id="reschedule-times" className="text-sm font-semibold">
              {date ? format(date, "EEE, MMM d") : "Times"}
            </h3>
            {!date ? (
              <p className="text-sm text-muted-foreground">Pick a day to see the free times.</p>
            ) : !current ? (
              <Spinner className="mx-auto mt-4" />
            ) : slots === null ? (
              <p className="text-sm text-muted-foreground">
                The free times couldn’t be loaded. Try another day.
              </p>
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
                      onClick={() => {
                        setSlot(s);
                        setMissing(false);
                      }}
                      className={cn(
                        "h-10 rounded-lg border border-primary text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40",
                        on ? "bg-primary text-primary-foreground" : "bg-card text-primary hover:bg-primary/5",
                      )}
                    >
                      {new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(
                        new Date(s.startAt),
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {missing ? (
              <p role="alert" className="text-sm text-destructive">
                Pick a day and a free time.
              </p>
            ) : null}
          </section>
        </div>

        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor={`reschedule-note-${meeting.id}`}>
            Note <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`reschedule-note-${meeting.id}`}
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example, I’m traveling that day"
            rows={2}
          />
        </div>

        <DialogFooter className="sm:grid sm:grid-cols-2">
          <Button variant="outline" disabled={busy} onClick={() => close(false)}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            onClick={() => (slot ? onSubmit(slot.startAt, note) : setMissing(true))}
          >
            {busy ? <Spinner className="size-4" /> : null}
            Send Request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
