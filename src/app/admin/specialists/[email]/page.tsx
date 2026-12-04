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

export const metadata: Metadata = { title: "Specialist" };

/**
 * Specialist detail. Read-only apart from the Active switch the list row
 * carries too: phone and address are the specialist's own, written from
 * their profile.
 */
export default async function SpecialistDetailPage({
  params,
}: {
  params: Promise<{ email: string }>;
}) {
  const { email } = await params;
  const specialist = await adminApi.specialist(decodeURIComponent(email));

  if (!specialist) notFound();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <InitialsAvatar
            name={specialist.name}
            src={specialist.avatarUrl}
            className="size-11 text-sm ring-2 ring-card"
          />
          <h1 className="text-2xl font-bold tracking-tight">
            {specialist.name}
          </h1>
        </div>
        {/* No switch until they sign up: the server refuses one (409). */}
        {specialist.invited ? (
          <span className="text-sm text-muted-foreground">Invited</span>
        ) : (
          <StaffActiveSwitch
            userId={specialist.userId}
            name={specialist.name}
            inactive={specialist.inactive}
            manager={false}
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-6">
        <DetailSection title="General information">
          <DetailRow label="Full name" value={specialist.name} />
          <DetailRow
            label="Email address"
            value={
              specialist.email && (
                <CopyText value={specialist.email} label="Copy email address" />
              )
            }
          />
          <DetailRow label="Service specialty" value={specialist.speciality} />
          <DetailRow label="Phone number" value={displayPhone(specialist.phone)} />
          <DetailRow label="Joined" value={specialist.joined} />
          {specialist.specialities.length > 0 && (
            <div>
              <dt className="text-sm text-muted-foreground">Service lines</dt>
              <dd className="mt-1">
                <ChipsCell items={specialist.specialities} />
              </dd>
            </div>
          )}
          <div>
            <dt className="text-sm text-muted-foreground">
              {specialist.companies.length === 1 ? "Company" : "Companies"}
            </dt>
            <dd className="mt-1">
              <ChipsCell items={specialist.companies} />
            </dd>
          </div>
        </DetailSection>

        <DetailSection title="Address">
          <DetailRow label="Address" value={specialist.addressLine1} />
          <DetailRow label="City" value={specialist.city} />
          <DetailRow label="State" value={specialist.state} />
          <DetailRow label="ZIP code" value={specialist.zip} />
          <DetailRow label="Country" value={countryLabel(specialist.country)} />
        </DetailSection>
      </div>
    </>
  );
}
