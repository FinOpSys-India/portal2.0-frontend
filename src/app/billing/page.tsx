import { redirect } from "next/navigation";

import { customerApi } from "@/lib/customer";

/**
 * Where Stripe's billing portal sends the customer back: the API's return URL
 * defaults to `{FRONTEND_URL}/billing`, with no company in it. One company goes
 * straight to its Billing page; an owner of several picks one first.
 */
export default async function BillingReturnPage() {
  const open = (await customerApi.workspaces()).filter((w) => !w.inactive);
  redirect(
    open.length === 1
      ? `/customer/${encodeURIComponent(open[0].id)}/billing`
      : "/company_select",
  );
}
