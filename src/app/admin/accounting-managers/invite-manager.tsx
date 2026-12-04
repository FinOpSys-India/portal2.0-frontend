"use client";

import { InviteDialog } from "@/components/admin/invite-dialog";
import { adminApi } from "@/lib/admin";

export function InviteManager() {
  return (
    <InviteDialog
      trigger="Invite accounting manager"
      title="Invite an accounting manager"
      staff
      onInvite={adminApi.inviteAccountingManager}
    />
  );
}
