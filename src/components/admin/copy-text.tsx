"use client";

import { Check, Copy } from "lucide-react";
import * as React from "react";

import { Hint } from "@/components/portal/hint";

/**
 * A value with a copy button after it, for the email on a detail page.
 *
 * The check stays for two seconds, and the live region says "Copied" so a
 * screen reader hears the same thing the check shows.
 */
export function CopyText({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard refused (insecure context, permission): the value is still
      // on screen to select by hand.
    }
  }

  const Icon = copied ? Check : Copy;

  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <span className="min-w-0 break-words">{value}</span>
      <Hint label={copied ? "Copied" : "Copy"}>
        <button
          type="button"
          onClick={copy}
          aria-label={label}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <Icon aria-hidden className="size-3.5" />
        </button>
      </Hint>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}
