import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChipsCell } from "@/components/admin/data-table";
import { DetailRow, DetailSection } from "@/components/admin/detail";
import { CopyText } from "@/components/admin/copy-text";
import { InitialsAvatar } from "@/components/admin/initials-avatar";
import { StaffActiveSwitch } from "@/components/portal/record-controls";
import { adminApi } from "@/lib/admin";
import { countryLabel } from "@/lib/company";
import { displayPhone } from "@/lib/phone";

export const metadata: Metadata = { title: "Accounting manager" };

/**
 * Accounting manager detail. Phone and address show a dash until the backend
 * has a manager profile read (see `adminApi.accountingManager`).
 */
export default async function AccountingManagerDetailPage({
  params,
}: {
  params: Promise<{ email: string }>;
}) {
  const { email } = await params;
  const manager = await adminApi.accountingManager(decodeURIComponent(email));

  if (!manager) notFound();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <InitialsAvatar
            name={manager.name}
            src={manager.avatarUrl}
            className="size-11 text-sm ring-2 ring-card"
          />
          <h1 className="text-2xl font-bold tracking-tight">{manager.name}</h1>
        </div>
        {/* No switch until they sign up: the server refuses one (409). */}
        {manager.invited ? (
          <span className="text-sm text-muted-foreground">Invited</span>
        ) : (
          <StaffActiveSwitch
            userId={manager.userId}
            name={manager.name}
            inactive={manager.inactive}
            manager={true}
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-6">
        <DetailSection title="General information">
          <DetailRow label="Full name" value={manager.name} />
          <DetailRow
            label="Email address"
            value={
              manager.email && (
                <CopyText value={manager.email} label="Copy email address" />
              )
            }
          />
          <DetailRow label="Phone number" value={displayPhone(manager.phone)} />
          <div>
            <dt className="text-sm text-muted-foreground">Assigned companies</dt>
            <dd className="mt-1">
              <ChipsCell items={manager.companies} />
            </dd>
          </div>
        </DetailSection>

        <DetailSection title="Address">
          <DetailRow label="Address" value={manager.addressLine1} />
          <DetailRow label="City" value={manager.city} />
          <DetailRow label="State" value={manager.state} />
          <DetailRow label="ZIP code" value={manager.zip} />
          <DetailRow label="Country" value={countryLabel(manager.country)} />
        </DetailSection>
      </div>
    </>
  );
}
