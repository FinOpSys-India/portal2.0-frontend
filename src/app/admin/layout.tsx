import type { Metadata } from "next";

import { AdminShell } from "@/components/admin/admin-shell";
import { NotificationBell } from "@/components/portal/portal-chrome";
import { ReassignNotice } from "@/components/portal/reassignment";
import { adminApi } from "@/lib/admin";
import { reassignmentNotifications } from "@/lib/portal";

export const metadata: Metadata = {
  title: { default: "Admin – FinOpSys", template: "%s – Admin – FinOpSys" },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Companies whose accounting manager was made Inactive (Nov 17). Swallowed:
  // a frame that fails over a reminder is worse than one without it.
  const pending = await adminApi.reassignments().catch(() => []);

  return (
    <AdminShell
      notifications={
        <NotificationBell
          items={reassignmentNotifications(pending, "accounting manager")}
        />
      }
    >
      <ReassignNotice
        title="Reassign accounting managers"
        description="These companies have an inactive accounting manager. Assign a new accounting manager to each company."
        items={pending}
        hrefBase="/admin/companies/"
      />
      {children}
    </AdminShell>
  );
}
