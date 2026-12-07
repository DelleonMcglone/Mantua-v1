import { Header } from "@/components/shell/Header.tsx";
import { Footer } from "@/components/shell/Footer.tsx";
import type { LegalDoc } from "@/components/legal/LegalPage.tsx";
import { AccessCodeForm } from "./AccessCodeForm.tsx";

interface Props {
  onSubmitCode: (code: string) => Promise<{ kind: "granted" } | { kind: "error"; message: string }>;
  onOpenDocs: () => void;
  onOpenLegal: (doc: LegalDoc) => void;
}

/**
 * The private-beta front door (owner, 2026-11-26): the logo-only header,
 * the brand hero and copy, the access code, the demo video under it, and
 * the home footer — all over
 * the night-sky art. Every in-app route shows this until the code is
 * entered (landing-core.ts `betaGate`); login stays inside the app. The
 * art is always dark, so the page's text is fixed light regardless of
 * the theme.
 */
export function LandingPage({ onSubmitCode, onOpenDocs, onOpenLegal }: Props) {
  return (
    <div
      className="theme-dark relative flex min-h-screen flex-col bg-[#07040f] text-white"
      data-testid="landing-page"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-cover bg-top"
        style={{ backgroundImage: "url(/assets/waitlist-bg.jpg)" }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-[#07040f]"
      />
      <div className="relative flex flex-1 flex-col">
        <Header
          minimal
          onNavigate={() => undefined}
          className="border-white/10 bg-black/25 backdrop-blur-sm"
        />
        <main className="flex flex-1 flex-col items-center px-5 pb-16 pt-10 sm:px-8 sm:pt-16">
          <section className="w-full max-w-4xl text-center">
            {/* The owner's wordmark art, lifted off its background so it
                sits straight on the night sky — exact letterforms. */}
            <img
              src="/assets/waitlist-hero.png"
              alt="Mantua — Programmable Sports Agents"
              width={1240}
              height={460}
              className="mx-auto w-full max-w-3xl"
              fetchPriority="high"
            />
            <h1 className="mx-auto mt-8 max-w-2xl text-[22px] font-medium leading-snug text-white sm:text-[26px]">
              Trade sports prediction markets with AI agents.
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-white/75 sm:text-[16px]">
              Research markets, size positions, and execute autonomously. You set the strategy. Your
              agent executes it.
            </p>
          </section>

          <section className="mt-10 w-full max-w-4xl text-center" aria-labelledby="beta-h">
            <h2
              id="beta-h"
              className="inline-flex items-center rounded-full border border-white/20 bg-white/5 px-3 py-1 text-[12px] font-medium uppercase tracking-[0.2em] text-white/75"
            >
              Private Beta
            </h2>
            <div className="mt-4">
              <AccessCodeForm onSubmit={onSubmitCode} />
            </div>
          </section>

          {/* The product walkthrough, directly under the access code (beta
              session 2026-12-06). It has sound, so it never autoplays: the
              poster shows until the visitor presses play, and only the
              metadata loads with the page so the form is not slowed. */}
          <section
            className="mx-auto mt-8 w-full max-w-[960px]"
            aria-label="Product demo"
            data-testid="demo-video"
          >
            <video
              src="/media/mantua-demo.mp4"
              poster="/media/mantua-demo-poster.jpg"
              controls
              playsInline
              preload="metadata"
              width={1920}
              height={1080}
              aria-label="Mantua product demo: your sports agent and matchup research"
              className="block h-auto w-full rounded-xl border border-white/10 bg-black"
            />
          </section>
        </main>
        <div className="border-white/10 text-white/80 [&_footer]:border-white/10">
          <Footer onOpenDocs={onOpenDocs} onOpenLegal={onOpenLegal} />
        </div>
      </div>
    </div>
  );
}
