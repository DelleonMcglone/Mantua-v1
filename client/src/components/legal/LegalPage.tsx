import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { SiteHeader } from "@/components/shell/SiteHeader.tsx";
import { CONTACT_EMAIL } from "@/lib/contact.ts";

/** The legal documents reachable from the home-page footer. */
export type LegalDoc = "privacy" | "terms" | "integrity";

/** Shown at the top of the Terms and Market Integrity policy. Bump when
 *  their text changes materially. */
export const EFFECTIVE_DATE = "October 2, 2026";

/** The Privacy Policy changes on its own; matches `PRIVACY_VERSION`. */
export const PRIVACY_EFFECTIVE_DATE = "December 29, 2026";

/** Governing law for the Terms. Set to Delaware on the basis that the
 *  operating entity is established there — re-check if that changes. The
 *  Terms deliberately stop short of naming a forum or committing to
 *  arbitration; that wording is for counsel to add. */
export const GOVERNING_LAW = "the State of Delaware, United States";

interface Props {
  title: string;
  /** When this document took effect, if not with the others. */
  effective?: string;
  /** Lead paragraph under the title. */
  intro: ReactNode;
  children: ReactNode;
  /** Back to the home page. */
  onBack: () => void;
  /** Opens the app shell, same as `SiteHeader`'s CTA. */
  onLaunch: () => void;
}

/**
 * Shared shell for the public legal pages — privacy, terms, market
 * integrity. Each renders outside the app shell, standalone, with its
 * own header, back affordance, and a minimal footer.
 *
 * The documents these pages carry are plain-language drafts written for
 * this product. None has been reviewed by counsel — treat the copy as a
 * starting point, not a cleared legal document.
 */
export function LegalPage({
  title,
  effective = EFFECTIVE_DATE,
  intro,
  children,
  onBack,
  onLaunch,
}: Props) {
  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <SiteHeader onLogoClick={onBack} onLaunch={onLaunch} />

      <main className="flex-1 w-full max-w-3xl mx-auto px-5 sm:px-8 py-12">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13px] text-text-dim hover:text-text transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </button>

        <h1 className="mt-6 text-3xl sm:text-4xl font-bold tracking-tight">{title}</h1>
        <p className="mt-3 text-[13px] text-text-mute">Effective {effective}</p>

        <div className="mt-8 text-[14px] leading-relaxed text-text-dim">{intro}</div>

        {children}
      </main>

      <footer className="border-t border-border-soft px-5 sm:px-8 py-8">
        <p className="text-[11px] text-text-mute text-center">
          © 2026 Mantua Intelligence. All rights reserved.
        </p>
      </footer>
    </div>
  );
}

/** A titled block of policy text. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-[17px] font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 text-[14px] leading-relaxed text-text-dim">{children}</div>
    </section>
  );
}

/** Bulleted list styled to match the policy body. */
export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="list-disc list-outside pl-5 marker:text-text-mute space-y-2">{children}</ul>
  );
}

/** Inline contact email styled as a policy link. */
export function ContactEmailLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="text-accent hover:text-accent-2 underline">
      {CONTACT_EMAIL}
    </a>
  );
}
