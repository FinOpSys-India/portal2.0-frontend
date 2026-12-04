import type { Metadata } from "next";
import Link from "next/link";

import { AUTH_PANELS, AuthHeading, AuthShell } from "@/components/auth/auth-shell";
import { AuthCard } from "@/components/auth/fields";
import { EndSession } from "./end-session";

export const metadata: Metadata = { title: "Signed out – FinOpSys" };

/**
 * Where src/lib/http.ts sends a session whose account an admin made Inactive,
 * and where a customer lands when every company they belong to is Inactive
 * (`?reason=company`): with no switcher and nothing to open, the portal is a
 * dead end, so they are signed out the same way.
 *
 * Its own page rather than a message on /login: the proxy sends a request for
 * /login that still holds an access cookie straight back to the portal, and the
 * portal answers 403 again — so the session has to be cleared first, from here,
 * which the proxy never guards (see the `login` exclusion in its matcher).
 */
export default async function InactiveAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const company = (await searchParams).reason === "company";

  return (
    <AuthShell panel={AUTH_PANELS.login}>
      <AuthCard>
        <AuthHeading title="You have been signed out">
          {company
            ? "Your company was made inactive by an administrator, so there is nothing to open. Please contact your administrator for help."
            : "Your account was made inactive by an administrator. Please contact your administrator for help."}
        </AuthHeading>

        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
        >
          Back to sign-in
        </Link>

        <EndSession />
      </AuthCard>
    </AuthShell>
  );
}
