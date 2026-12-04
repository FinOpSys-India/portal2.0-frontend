"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Video } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { meetingsApi, type MicrosoftStatus } from "@/lib/meetings";

/**
 * The manager's Microsoft (Teams) connection: their own finopsys.ai account,
 * connected once, so the portal can create Teams meetings on their calendar
 * and customers can book their free times. Nothing when the status could not
 * be read.
 */
export function MicrosoftConnection({ status }: { status: MicrosoftStatus | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);

  if (!status) return null;

  async function connect() {
    setBusy(true);
    try {
      window.location.assign(await meetingsApi.microsoftConnectUrl());
    } catch (err) {
      console.error(err);
      toast.error("Microsoft sign-in is currently unavailable. Try again later.");
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await meetingsApi.disconnectMicrosoft();
      toast.success("Microsoft account disconnected.");
      setConfirming(false);
      router.refresh();
    } catch (err) {
      console.error(err);
      toast.error("We couldn’t disconnect your Microsoft account. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const text = !status.configured
    ? "Microsoft Teams scheduling is currently unavailable."
    : status.connected
      ? `Connected as ${status.accountEmail ?? "your Microsoft account"}. New meetings go on your Outlook calendar.`
      : "Connect your finopsys.ai Microsoft account to create Teams meetings and let clients book your free times.";

  return (
    <section
      aria-label="Microsoft Teams connection"
      className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card px-5 py-4"
    >
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary">
        <Video className="size-5" />
      </span>
      <div className="grid min-w-0 flex-[1_1_16rem] gap-0.5">
        <span className="text-sm font-medium">Microsoft Teams</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </div>
      {!status.configured ? (
        <Badge variant="secondary">Not set up</Badge>
      ) : status.connected ? (
        <>
          <Badge variant="secondary" className="border-transparent bg-[#dcfce7] text-[#166534]">
            Connected
          </Badge>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(true)}>
            Disconnect
          </Button>
        </>
      ) : (
        <Button size="sm" disabled={busy} onClick={connect}>
          Connect Microsoft account
        </Button>
      )}

      <Dialog open={confirming} onOpenChange={(open) => !busy && setConfirming(open)}>
        <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl" showCloseButton={!busy}>
          <DialogHeader>
            <DialogTitle>Disconnect your Microsoft account?</DialogTitle>
            <DialogDescription>
              You’ll need to reconnect to schedule new Teams meetings and share your availability with clients.
              Existing meetings will stay on your calendar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              Stay connected
            </Button>
            <Button variant="destructive" disabled={busy} onClick={disconnect}>
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/**
 * Microsoft sends the manager back here with `?microsoft=<result>`. Say how
 * it went once, then take the parameter off the address so a reload or a
 * bookmark does not say it again.
 */
export function MicrosoftReturn() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const result = params.get("microsoft");

  React.useEffect(() => {
    if (!result) return;
    if (result === "connected") toast.success("Microsoft account connected.");
    else toast.error("We couldn’t connect your Microsoft account. Try again.");
    const next = new URLSearchParams(params.toString());
    next.delete("microsoft");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [result, params, pathname, router]);

  return null;
}
