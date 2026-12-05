import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found – FinOpSys" };

// Grid lines, bottom glow and base gradient, back to front in one background stack.
const backdrop = {
  backgroundImage: [
    "linear-gradient(to right, rgb(237 233 254 / 0.07) 1px, transparent 1px)",
    "linear-gradient(to bottom, rgb(237 233 254 / 0.07) 1px, transparent 1px)",
    "radial-gradient(ellipse 62% 50% at 50% 104%, #faf7ff 0%, #ede9fe 10%, #c9b8fa 24%, #a385ee 38%, rgb(127 86 217 / 0.72) 54%, rgb(121 57 239 / 0.28) 72%, rgb(121 57 239 / 0) 88%)",
    "linear-gradient(to bottom, #0f0a24 0%, #150e33 38%, #1a1240 62%, #2a1a66 100%)",
  ].join(", "),
  backgroundSize: "128px 128px, 128px 128px, 100% 100%, 100% 100%",
  backgroundPosition: "center top, center top, center, center",
};

export default function NotFound() {
  return (
    <div className="relative isolate flex min-h-dvh w-full flex-col bg-[#0f0a24] font-sans text-white">
      {/* Decorative layer: clipped here, never on the page */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden select-none"
        style={backdrop}
      >
        <span className="absolute top-[52%] left-1/2 -translate-x-1/2 -translate-y-1/2 text-[clamp(280px,44vw,680px)] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap text-[rgb(237_233_254/0.07)] [-webkit-text-stroke:2px_rgb(237_233_254/0.16)] [mask-image:linear-gradient(to_bottom,#000_25%,transparent_90%)]">
          404
        </span>
      </div>

      <header className="px-8 pt-8">
        <Link
          href="/"
          className="inline-block rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ede9fe]"
        >
          {/* The mark is #141414 + #7939EF and both vanish on this backdrop,
              so it renders white, as on the sign-in panel. */}
          <Image
            src="/brand/logo.svg"
            alt="FinOpSys"
            width={139}
            height={32}
            priority
            className="brightness-0 invert"
          />
        </Link>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center gap-5 px-6 pt-6 pb-[14vh] text-center">
        <h1 className="text-[clamp(40px,4.4vw,64px)] leading-[1.1] font-semibold tracking-[-0.03em] text-white">
          Page not found
        </h1>
        <p className="max-w-[440px] text-base leading-[1.6] text-balance text-[#e9e4fb]">
          We can&apos;t find the page you&apos;re looking for. The link may be
          broken, or the page may have moved.
        </p>
        <Button
          asChild
          className="mt-3 h-12 rounded-full bg-white px-7 text-base font-semibold text-[#2e1a6b] shadow-none hover:bg-[#ede9fe] focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ede9fe]"
        >
          <Link href="/">Go home</Link>
        </Button>
      </main>
    </div>
  );
}
