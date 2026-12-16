import { useEffect, useState } from "react";
import { BarChart3, Bot } from "lucide-react";
import { usePrivy } from "@privy-io/react-auth";
import { Button } from "@/components/ui/button.tsx";
import { api } from "@/lib/api.ts";
import { usd } from "@/lib/format.ts";
import { useAgentPortfolio } from "@/features/agent/use-agent-portfolio.ts";
import { SPORTS } from "@/features/markets/sports.ts";
import { agentCardView, type AgentCardAction } from "./agent-card-core.ts";

interface Props {
  /** Opens Ask Mantua and asks the day's research prompt, once. */
  onStartResearch: () => void;
  onLogin: () => void;
  /** The existing creation flow: the agent sets itself up in its chat. */
  onCreateAgent: () => void;
  /** The existing Agent tab in Profile & Portfolio. */
  onManageAgent: () => void;
}

/** Leagues whose games can be traded on Mantua today; the rest are schedules. */
const TRADABLE = SPORTS.filter((s) => s.coverage === "launch").map((s) => s.label);

/**
 * The home page's compact intelligence section: two actions, in place of
 * the two tall prompt cards. Research opens the floating assistant; the
 * agent card says what the account's own data says and nothing more.
 */
export function MantuaIntelligence({
  onStartResearch,
  onLogin,
  onCreateAgent,
  onManageAgent,
}: Props) {
  return (
    <section aria-labelledby="mantua-intelligence" data-testid="mantua-intelligence">
      <h2
        id="mantua-intelligence"
        className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-text-mute"
      >
        Mantua Intelligence
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div
          data-testid="research-card"
          className="flex flex-col gap-2 rounded-md border border-border-soft bg-bg-elev p-4"
        >
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <BarChart3 className="h-4 w-4 text-text-dim" aria-hidden /> Research Markets
          </div>
          <p className="text-[13px] leading-snug text-text-dim">
            Analyze today's games, probabilities and markets.
          </p>
          <p className="text-[11px] leading-snug text-text-mute" data-testid="research-coverage">
            {TRADABLE.length > 0
              ? `Markets you can trade: ${TRADABLE.join(", ")}. Other leagues show schedules, facts and odds, with markets on games that have a sportsbook line.`
              : "Leagues show schedules, facts and odds."}
          </p>
          <div className="mt-auto pt-1">
            <Button size="sm" className="h-10 md:h-9" onClick={onStartResearch}>
              Start Research
            </Button>
          </div>
        </div>
        <AgentCard onLogin={onLogin} onCreateAgent={onCreateAgent} onManageAgent={onManageAgent} />
      </div>
    </section>
  );
}

/** The agent's own status line; null when the read fails, so it is not shown. */
function useAgentStatus(enabled: boolean): "active" | "paused" | null | undefined {
  const [status, setStatus] = useState<"active" | "paused" | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .get<{ status: "active" | "paused" }>("/api/agent/policy")
      .then((p) => {
        if (!cancelled) setStatus(p.status === "paused" ? "paused" : "active");
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return enabled ? status : undefined;
}

function AgentCard({ onLogin, onCreateAgent, onManageAgent }: Omit<Props, "onStartResearch">) {
  const { ready, authenticated } = usePrivy();
  const agent = useAgentPortfolio();
  const exists = agent.agentAddress !== null;
  const status = useAgentStatus(exists);
  const view = agentCardView({
    authReady: ready,
    authenticated,
    agentAddress: agent.agentAddress,
    notProvisioned: agent.notProvisioned,
    error: agent.error,
    balanceUsd: exists ? agent.balances.reduce((sum, b) => sum + b.usdValue, 0) : null,
    status,
  });
  const act: Record<AgentCardAction, (() => void) | undefined> = {
    login: onLogin,
    create: onCreateAgent,
    manage: onManageAgent,
    retry: () => {
      window.dispatchEvent(new Event("mantua:refresh-portfolio"));
    },
    none: undefined,
  };
  const onClick = act[view.action];
  return (
    <div
      data-testid="agent-card"
      data-state={view.action}
      className="flex flex-col gap-2 rounded-md border border-border-soft bg-bg-elev p-4"
    >
      <div className="flex items-center gap-2 text-[14px] font-semibold">
        <Bot className="h-4 w-4 text-text-dim" aria-hidden /> {view.title}
      </div>
      <p className="text-[13px] leading-snug text-text-dim">{view.description}</p>
      {(view.status !== undefined || view.balanceUsd !== undefined) && (
        <p
          className="flex flex-wrap items-center gap-x-3 text-[12px]"
          data-testid="agent-card-facts"
        >
          {view.status !== undefined && (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className={`inline-block h-2 w-2 rounded-full ${view.status === "Paused" ? "bg-red" : "bg-green"}`}
              />
              {view.status}
            </span>
          )}
          {view.balanceUsd !== undefined && (
            <span className="text-text-dim">
              Balance <span className="font-mono text-text">{usd(view.balanceUsd)}</span>
            </span>
          )}
        </p>
      )}
      <div className="mt-auto pt-1">
        <Button
          size="sm"
          className="h-10 md:h-9"
          disabled={!onClick}
          onClick={onClick}
          data-testid="agent-card-cta"
        >
          {view.cta}
        </Button>
      </div>
    </div>
  );
}
