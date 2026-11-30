"use client";

import { InviteDialog } from "@/components/admin/invite-dialog";
import { adminApi } from "@/lib/admin";

/** `roles` are the `SPECIALIST` specific-role names from `GET /roles`. */
export function InviteSpecialist({ roles }: { roles: string[] }) {
  return (
    <InviteDialog
      trigger="Invite Specialist"
      title="Invite a Specialist"
      staff
      roles={roles}
      onInvite={adminApi.inviteSpecialist}
    />
  );
}
