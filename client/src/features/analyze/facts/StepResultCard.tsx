import { memo, type ReactNode } from "react";
import { cardVerdict } from "@/features/agent/card-check.ts";
import { CardBoundary } from "@/features/agent/CardBoundary.tsx";
import type { FollowUp } from "@/features/visualizations/follow-ups.ts";
import { rec, str } from "@/features/visualizations/guards.ts";
import type { ChatStep } from "../analyze-turns.ts";
import { AgentCard } from "./AgentCards.tsx";
import { notAsked } from "./card-prompts.ts";
import { FactCardView, UnreadableFacts } from "./FactCardView.tsx";
import type { FactCard, FactContext } from "./fact-card.ts";
import { factCardFor } from "./fact-tables.ts";

/** Tools the Sports Agent has a card for. */
const AGENT_CARDS: ReadonlySet<string> = new Set([
  "mantua_analyze_market",
  "mantua_slate_intelligence",
  "mantua_prediction_market_prices",
  "mantua_research_further",
]);

interface Props {
  step: ChatStep;
  /** Whether this step's own chart is drawn above. */
  charted: boolean;
  asked: readonly string[];
  /** Asks a question in this chat; undefined when the reply offers none. */
  onAsk: ((text: string) => void) | undefined;
  /** What the Sports Agent knows of the read beside its result. */
  known?: Omit<FactContext, "charted">;
  /** What the Sports Agent puts under a card: its Confirm button, a transaction. */
  footer?: (card: FactCard) => ReactNode;
}

/** One follow-up question per chip, asked as the reader's own. */
function AskChips({ prompts, onAsk }: { prompts: readonly FollowUp[] } & Pick<Props, "onAsk">) {
  if (onAsk === undefined || prompts.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5" data-testid="card-follow-ups">
      {prompts.map((p) => (
        <button
          key={p.text}
          type="button"
          title={p.text}
          onClick={() => {
            onAsk(p.text);
          }}
          className="min-h-11 max-w-full cursor-pointer rounded-full border border-border-soft px-3 py-1 text-left text-[12px] text-text-dim transition-colors hover:border-accent hover:text-text md:min-h-0"
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** A finding one of the Sports Agent's cards draws: "ok", and about a game Mantua models. */
const isAgentCard = ({ tool, data }: ChatStep): boolean => {
  const d = rec(data);
  return AGENT_CARDS.has(tool) && str(d?.["status"]) === "ok" && d?.["kind"] !== "schedule";
};

function Result({ step, charted, asked, onAsk, known, footer }: Props) {
  if (isAgentCard(step)) {
    if (!cardVerdict(step.tool, step.data).draw) return <UnreadableFacts />;
    return (
      <div
        data-testid="agent-result-card"
        className="min-w-0 rounded-md border border-border-soft bg-bg-elev p-3.5"
      >
        <AgentCard
          tool={step.tool}
          data={step.data}
          asked={asked}
          chips={(prompts) => <AskChips prompts={notAsked(prompts, asked)} onAsk={onAsk} />}
        />
      </div>
    );
  }
  const card = factCardFor(step.tool, step.data, { ...known, charted });
  if (card === "covered") return null;
  if (card === null) return <UnreadableFacts />;
  return <FactCardView card={card}>{footer?.(card)}</FactCardView>;
}

/**
 * A read the model was not given, shown to the reader in full beside its
 * pill (`display: "card"`). A read without the flag draws nothing here, so
 * the reply is the pills, charts and prose it always was. The step keeps
 * its identity while text streams, so a card is not drawn again for each word.
 */
export const StepResultCard = memo(function StepResultCard(props: Props) {
  const { step } = props;
  if (step.display !== "card" || step.status !== "ok") return null;
  if (step.dropped) {
    return (
      <p className="text-[12px] text-text-mute">
        These figures are no longer stored. Ask again to see them.
      </p>
    );
  }
  return (
    <CardBoundary tool={step.tool} fallback={<UnreadableFacts />}>
      <Result {...props} />
    </CardBoundary>
  );
});
