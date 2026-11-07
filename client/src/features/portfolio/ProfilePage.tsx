import { Bot, LogOut, Megaphone } from "lucide-react";
import { StrategiesSection } from "./StrategiesSection.tsx";
import { MarketPositionsSection } from "./MarketPositionsSection.tsx";
import { ComboPositionsSection } from "@/features/combos/ComboPositionsSection.tsx";
import { InstitutionSection } from "@/features/institution/InstitutionSection.tsx";
import { SettledPositionsSection } from "./EconomicsSections.tsx";
import { PaperPortfolioSection } from "./PaperPortfolioSection.tsx";
import { ProfileWalletSection } from "./ProfileWalletSection.tsx";
import { usePortfolioEconomics } from "./use-portfolio-economics.ts";
import { NotificationSettings } from "@/features/notifications/NotificationSettings.tsx";
import { PanelHeader } from "@/components/shell/PanelHeader.tsx";
import { PanelSubHeader } from "@/components/shell/PanelSubHeader.tsx";
import { Button } from "@/components/ui/button.tsx";

interface Props {
  walletAddress?: string | undefined;
  onOpenAgent: () => void;
  /** Task 070 — the agent's public page and posting settings. */
  onOpenSocial: () => void;
  onLogout: () => void;
  onClose?: () => void;
}

/**
 * B6-008 — the profile page the header's profile button lands on. The
 * portfolio lives here rather than as standalone nav: while this route is
 * open, the left column shows the full portfolio (balances + assets), and
 * this panel holds the account itself — wallet, market positions, combos,
 * the agent wallet, and (task 071) notifications.
 *
 * Market positions (B6-009) render an honest empty state until the Dynamic
 * Market Hook deploys — there is nothing to show before markets exist, and
 * pretending otherwise would be worse than saying so.
 */
export function ProfilePage({
  walletAddress,
  onOpenAgent,
  onOpenSocial,
  onLogout,
  onClose,
}: Props) {
  // Phase 9 / PF-012 — the settled-position history.
  const economics = usePortfolioEconomics(walletAddress ?? null);

  return (
    <>
      <PanelHeader />
      <PanelSubHeader
        title="Profile"
        subtitle="Your wallet, positions, and agent"
        {...(onClose ? { onClose } : {})}
      />
      <div className="flex-1 overflow-auto px-5 pb-6">
        <ProfileWalletSection walletAddress={walletAddress} />
        <InstitutionSection />

        <MarketPositionsSection />
        <ComboPositionsSection
          onOpenBuilder={() => {
            window.dispatchEvent(new Event("mantua:open-combos"));
          }}
        />
        <SettledPositionsSection econ={economics} />

        {/* Task 109 (D-145) — simulated, kept apart from the real positions above. */}
        <PaperPortfolioSection />

        <StrategiesSection />

        <section className="mt-3 rounded-md border border-border-soft px-4 py-3.5">
          <h3 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-mute">
            <Bot className="h-3.5 w-3.5" /> Agent wallet
          </h3>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-text-dim">
            Your agent&apos;s wallet, funding, and spending cap live in the Agent panel.
          </p>
          <Button variant="ghost" size="sm" className="mt-2.5" onClick={onOpenAgent}>
            Open agent
          </Button>
        </section>

        <section className="mt-3 rounded-md border border-border-soft px-4 py-3.5">
          <h3 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-text-mute">
            <Megaphone className="h-3.5 w-3.5" /> Agent voice &amp; public page
          </h3>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-text-dim">
            Claim a public handle for your agent&apos;s track record — derived from its
            chain-verified trades, never edited — and choose what it may post.
          </p>
          <Button variant="ghost" size="sm" className="mt-2.5" onClick={onOpenSocial}>
            Manage voice &amp; page
          </Button>
        </section>

        <NotificationSettings />

        <Button variant="ghost" size="sm" className="mt-4 w-full" onClick={onLogout}>
          <LogOut className="mr-1.5 h-3.5 w-3.5" /> Log out
        </Button>
      </div>
    </>
  );
}
