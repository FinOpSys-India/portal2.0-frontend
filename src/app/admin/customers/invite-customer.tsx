"use client";

import { InviteDialog } from "@/components/admin/invite-dialog";
import { adminApi } from "@/lib/admin";

export function InviteCustomer() {
  return (
    <InviteDialog
      trigger="Invite client"
      title="Invite a client"
      onInvite={adminApi.inviteCustomer}
    />
  );
}
