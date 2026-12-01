"use client";

import * as React from "react";
import { CreditCard } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { billingPortal } from "@/lib/billing";

/**
 * Payment Settings (Dec 1): Stripe's own page, where the owner updates the card
 * and sees or pays invoices. Owner-facing only: an admin opening it would be
 * changing the customer's card.
 */
export function PaymentSettings({ companyId }: { companyId: string }) {
  const [busy, setBusy] = React.useState(false);

  async function open() {
    setBusy(true);
    try {
      window.location.assign(await billingPortal(companyId));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't open the billing page. Try again.");
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={open}>
      {busy ? <Spinner className="size-4" /> : <CreditCard aria-hidden />}
      Payment Settings
    </Button>
  );
}
