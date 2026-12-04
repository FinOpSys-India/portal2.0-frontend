"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";

/**
 * The last line of defense for a failed render.
 *
 * A 401 never reaches here — `lib/http.ts` turns that into a redirect to the
 * login screen, which is the only failure with an obvious remedy. What lands
 * here is everything else: a 402 from the paywall, a 403, a backend that is
 * down, a shape that did not parse. Before this existed all of them rendered
 * Next's raw error overlay with a stack trace, which tells a user nothing and
 * shows them rather more than it should.
 *
 * `unstable_retry()` re-fetches and re-renders the segment rather than
 * reloading the page, so a transient failure costs one click. (`reset()` only
 * re-renders, which would replay the same failed fetch.)
 */
export default function ErrorBoundary({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  React.useEffect(() => {
    // The digest is what correlates this with the server log; the message is
    // stripped in production builds and the digest is all there is.
    console.error("Render failed:", error);
  }, [error]);

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 text-center">
        <h1 className="text-lg font-semibold">We couldn’t load this page</h1>

        <p className="mt-2 text-sm text-muted-foreground">
          {/* Never the error's own text: on the client it can be the server's
              message, written for logs. The console line above keeps it. */}
          Try again, or return to the home page.
        </p>

        {error.digest ? (
          <p className="mt-3 break-all font-mono text-xs text-muted-foreground">
            Reference code: {error.digest}
          </p>
        ) : null}

        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => unstable_retry()}>Try again</Button>
          <Button variant="outline" asChild>
            <Link href="/">Go home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
