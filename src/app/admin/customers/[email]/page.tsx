import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChipsCell } from "@/components/admin/data-table";
import { DetailRow, DetailSection } from "@/components/admin/detail";
import { CopyText } from "@/components/admin/copy-text";
import { InitialsAvatar } from "@/components/admin/initials-avatar";
import { RoleBadge } from "@/components/admin/role-badge";
import { adminApi } from "@/lib/admin";
import { countryLabel } from "@/lib/company";
import { displayPhone } from "@/lib/phone";

export const metadata: Metadata = { title: "Client" };

/**
 * Customer detail. Read-only throughout: every field here is written by the
 * customer from their own portal, and admin has no edit path in 1.0.
 */
export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ email: string }>;
}) {
  const { email } = await params;
  const customer = await adminApi.customer(decodeURIComponent(email));

  if (!customer) notFound();

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <InitialsAvatar
          name={customer.name}
          src={customer.avatarUrl}
          className="size-11 text-sm ring-2 ring-card"
        />
        <h1 className="text-2xl font-bold tracking-tight">{customer.name}</h1>
        <RoleBadge role={customer.role} />
      </div>

      <div className="grid grid-cols-1 gap-6">
        <DetailSection title="General information">
          <DetailRow label="Full name" value={customer.name} />
          <DetailRow
            label="Email address"
            value={
              customer.email && (
                <CopyText value={customer.email} label="Copy email address" />
              )
            }
          />
          <DetailRow label="Job title" value={customer.position} />
          <DetailRow label="Phone number" value={displayPhone(customer.phone)} />
          {/* A customer can belong to more than one company. */}
          <div>
            <dt className="text-sm text-muted-foreground">
              {customer.companies.length === 1 ? "Company" : "Companies"}
            </dt>
            <dd className="mt-1">
              <ChipsCell items={customer.companies} />
            </dd>
          </div>
        </DetailSection>

        <DetailSection title="Address">
          <DetailRow label="Address" value={customer.addressLine1} />
          <DetailRow label="City" value={customer.city} />
          <DetailRow label="State" value={customer.state} />
          <DetailRow label="ZIP code" value={customer.zip} />
          <DetailRow label="Country" value={countryLabel(customer.country)} />
        </DetailSection>
      </div>
    </>
  );
}
