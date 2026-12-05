"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http";
import { requestReactivation } from "@/lib/portal";

/**
 * Request Reactivation (Dec 1), beside an Inactive company on the owner's
 * Companies list. Support is emailed; only an admin can switch it back on, so
 * the row stays Inactive and the button says the request went.
 */
export function RequestReactivation({ companyId, name }: { companyId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);

  async function send() {
    setBusy(true);
    try {
      await requestReactivation(companyId, message);
      toast.success("Your reactivation request was sent to FinOpSys Support.");
      setSent(true);
      setOpen(false);
      setMessage("");
    } catch (err) {
      if (err instanceof ApiError && err.code === "COMPANY_NOT_INACTIVE") {
        // Someone switched it back on meanwhile: the row is stale, not the request.
        toast.error("This company is already active.");
        setOpen(false);
        router.refresh();
      } else {
        console.error(err);
        toast.error("We couldn’t send your reactivation request. Try again.");
      }
    }
    setBusy(false);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <Button
        size="sm"
        variant="outline"
        disabled={sent}
        onClick={() => setOpen(true)}
        // Above the row: an Inactive row has no link, but keep it clickable anyway.
        className="relative z-10 h-7"
      >
        {sent ? "Request sent" : "Request reactivation"}
      </Button>
      <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Request company reactivation</DialogTitle>
          <DialogDescription>
            We’ll send your request to FinOpSys Support. {name} will stay inactive until our team
            reactivates it.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor={`reactivate-${companyId}`}>
            Message <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`reactivate-${companyId}`}
            value={message}
            maxLength={1000}
            rows={4}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Add any details our support team should know."
          />
        </div>
        <DialogFooter className="sm:grid sm:grid-cols-2">
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={send}>
            {busy ? "Sending…" : "Send request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
