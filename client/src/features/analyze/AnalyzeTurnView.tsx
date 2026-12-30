/**
 * One turn of the Analyze & Research thread: the reader's question as a
 * bubble, or the analyst's reply with its source pills, charts, text and,
 * on the latest finished reply, its chart follow-up prompts (Task 120).
 */
import { useMemo } from "react";
import { Banner } from "@/components/ui/banner.tsx";
import { Spinner } from "@/features/agent/agent-primitives.tsx";
import { UserBubble, RichText, Caret } from "@/features/agent/chat-text.tsx";
import { SourcePill } from "@/features/agent/SourcePill.tsx";
import { PredictionNote } from "@/features/markets/PredictionNote.tsx";
import { ChartFollowUps } from "@/features/visualizations/ChartFollowUps.tsx";
import { turnFollowUps } from "@/features/visualizations/follow-ups.ts";
import { StepVisualizations } from "@/features/visualizations/VisualizationRenderer.tsx";
import { visualizationsForSteps } from "@/features/visualizations/visualization-registry.ts";
import { StepResultCard } from "./facts/StepResultCard.tsx";
import { offersPrompts, type ChatTurn, type Turn } from "./analyze-turns.ts";

interface TurnProps {
  /** Every question asked in the thread: none is offered again as a prompt. */
  asked: readonly string[];
  /** Asks a question as the reader's own. Given to the latest turn only. */
  onAsk: ((text: string) => void) | undefined;
  /** GuestNotice, under this turn, already says why it waits on a sign-in. */
  noticed: boolean;
}

export function AnalyzeTurnView({ turn, ...rest }: TurnProps & { turn: Turn }) {
  if (turn.role === "user") return <UserBubble text={turn.text} />;
  return <ChatTurnView turn={turn} {...rest} />;
}

function ChatTurnView({ turn, asked, onAsk, noticed }: TurnProps & { turn: ChatTurn }) {
  // Task 116 — charts come from the tool results this turn already holds.
  // `steps` keeps its identity while text streams, so a chart never redraws
  // or moves under the reader. Task 120 — the question orders them.
  const visuals = useMemo(
    () => visualizationsForSteps(turn.steps, turn.question),
    [turn.steps, turn.question],
  );
  const offer = offersPrompts(turn, onAsk !== undefined) ? onAsk : undefined;
  const prompts = useMemo(() => turnFollowUps(visuals, asked), [visuals, asked]);
  const thinking = turn.streaming && turn.text === "";
  return (
    <div className="self-stretch flex flex-col gap-2.5">
      {thinking && (
        <div className="flex items-center gap-2">
          <Spinner agent />
          <span className="text-[13px] text-text-dim">Researching…</span>
        </div>
      )}
      {turn.parts.map((part, i) => {
        if (part.kind === "step") {
          const step = turn.steps.find((st) => st.id === part.id);
          return step ? (
            <div key={part.id} className="flex min-w-0 flex-col gap-2.5">
              <SourcePill tool={step.tool} status={step.status} />
              <StepVisualizations items={visuals.get(step.id)} />
              <StepResultCard
                step={step}
                charted={visuals.has(step.id)}
                asked={asked}
                onAsk={offer}
              />
            </div>
          ) : null;
        }
        const last = i === turn.parts.length - 1;
        return (
          <div
            key={`text-${String(i)}`}
            className="text-[13px] text-text leading-relaxed"
            style={{ whiteSpace: "pre-wrap", maxWidth: "92%" }}
          >
            <RichText text={part.text} />
            {turn.streaming && last && <Caret />}
          </div>
        );
      })}
      {turn.failed && !(turn.needsLogin && noticed) && (
        <Banner tone="error" icon="⊘" title="Something went wrong">
          {turn.failed}
        </Banner>
      )}
      {/* T-022: an analysis is a view, never a promise. */}
      {!turn.streaming && turn.text && <PredictionNote />}
      {/* Last in the reply, so nothing above moves when they appear or go. */}
      {offer && <ChartFollowUps prompts={prompts} onAsk={offer} />}
    </div>
  );
}
