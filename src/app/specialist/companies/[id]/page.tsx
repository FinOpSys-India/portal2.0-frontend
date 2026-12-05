import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DetailRow, DetailSection } from "@/components/admin/detail";
import {
  AvatarStack,
  InitialsAvatar,
} from "@/components/admin/initials-avatar";
import { PageHeader } from "@/components/portal/portal-shell";
import { FrozenNotice } from "@/components/portal/record-controls";
import { scopeSwitch, scoped } from "@/lib/manager";
import { specialistApi } from "@/lib/specialist";
import { countryLabel, formatEin } from "@/lib/company";

export const metadata: Metadata = { title: "Company" };

/**
 * Company — the client's record, read-only.
 *
 * No Current Plans table: the design leaves it out for the specialist
 * (docs/specialist-portal.md), and what a company pays is the manager's
 * business, not the person doing the work.
 *
 * The design's field set here — Display Name, Legal Name, House Number, Street
 * Name, Pin Code — is a different address model from the one the app stores,
 * not a relabel. Ported against the schema that exists.
 */
export default async function SpecialistCompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string }>;
}) {
  const [{ id }, { company: picked }] = await Promise.all([
    params,
    searchParams,
  ]);

  // The record here IS a company: same rule as the manager's copy of this
  // screen, and the switcher moves the page to the chosen company's own.
  const elsewhere = scopeSwitch({
    picked,
    owners: [id],
    stay: `/specialist/companies/${encodeURIComponent(id)}`,
    leave: (to) => scoped(`/specialist/companies/${encodeURIComponent(to)}`, to),
  });
  if (elsewhere) redirect(elsewhere);

  // Null covers both "no such company" and "you do not work for it".
  const company = await specialistApi.company(id);
  if (!company) notFound();

  if (company.inactive) {
    return (
      <>
        <PageHeader title="Company details" description={company.name} />
        <FrozenNotice>
          This company is inactive, so nothing under it can be opened until an
          administrator makes it active again.
        </FrozenNotice>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Company details" description={company.name} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid grid-cols-1 gap-6">
          <DetailSection title="General information">
            <DetailRow label="Company name" value={company.name} />
            <DetailRow label="Company email" value={company.email} />
            <DetailRow label="EIN" value={formatEin(company.enNumber)} />
            <DetailRow
              label="Active services"
              value={company.activeServices.join(", ")}
            />
          </DetailSection>

          <DetailSection title="Address">
            <DetailRow label="Address" value={company.addressLine1} />
            <DetailRow label="City" value={company.city} />
            <DetailRow label="State" value={company.state} />
            <DetailRow label="ZIP code" value={company.zip} />
            <DetailRow label="Country" value={countryLabel(company.country)} />
          </DetailSection>
        </div>

        <section className="grid gap-4 rounded-xl border border-border bg-card p-6 lg:self-start">
          <div className="flex items-center gap-3">
            <InitialsAvatar
              name={company.owner}
              src={company.ownerAvatarUrl}
              className="size-10"
            />
            <div className="min-w-0">
              <p className="truncate font-semibold">{company.owner}</p>
              <p className="text-sm text-muted-foreground">Owner</p>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <p className="mb-3 text-sm text-muted-foreground">Team members</p>
            <AvatarStack people={company.teamMembers} max={6} />
          </div>
        </section>
      </div>
    </>
  );
}
