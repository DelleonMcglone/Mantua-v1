import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowLeft, Bot, Check, X } from "lucide-react";
import { PanelHeader } from "@/components/shell/PanelHeader.tsx";
import { Banner } from "@/components/ui/banner.tsx";
import { ARC_CHAIN_ID } from "@/lib/chains.ts";
import { Button } from "@/components/ui/button.tsx";
import { useAgentPortfolio } from "./use-agent-portfolio.ts";
import { AgentWalletStrip, shortAddr } from "./agent-gate.tsx";
import { DetailRows, Spinner, TxRow } from "./agent-primitives.tsx";
import { SourcePill } from "./SourcePill.tsx";
import { CardBoundary, UnreadableResult } from "./CardBoundary.tsx";
import { mayRetry, stepView, type ToolStep } from "./step-view.ts";
import { actionTitle, cardDetail, DETAIL_FIRST, withNames } from "./card-details.ts";
import { StepResultCard } from "@/features/analyze/facts/StepResultCard.tsx";
import { FactBody } from "@/features/analyze/facts/FactCardView.tsx";
import type { FactCard } from "@/features/analyze/facts/fact-card.ts";
import {
  argsWithNamed,
  gamesNamed,
  learnNamed,
  learnNames,
  namedSide,
  NO_NAMES,
  type KnownNames,
} from "@/features/analyze/facts/known-names.ts";
import { confirmRefusal } from "./confirm-check.ts";
import { stepFailure } from "./step-failure.ts";
import { StepVisualizations } from "@/features/visualizations/VisualizationRenderer.tsx";
import { visualizationsForSteps } from "@/features/visualizations/visualization-registry.ts";
import { appendStep, appendText, type MessagePart } from "./message-parts.ts";
import { SummaryCard, type SummaryRow } from "./SummaryCard.tsx";
import {
  BasketFillsCard,
  BasketPreviewCard,
  type BasketFillLeg,
  type BasketPreviewLeg,
} from "./BasketCard.tsx";
import { streamAgentChat, AgentStreamError, type AgentChatEvent } from "./agent-stream.ts";
import { UserBubble, RichText, Caret } from "./chat-text.tsx";
import { PredictionNote } from "@/features/markets/PredictionNote.tsx";
import { AGENT_INPUT_EVENT, readAgentInput, sourceOf } from "@/features/voice/spoken-command.ts";
import { SlateCard } from "./SlateCard.tsx";
import { MatchupBriefCard } from "./MatchupBriefCard.tsx";
import { PredictionMarketCard } from "./PredictionMarketCard.tsx";
import { SocialPostsCard } from "./SocialPostsCard.tsx";
import type { SocialPostsResult } from "./social-posts-core.ts";
import { ResearchDossierCard } from "./ResearchDossierCard.tsx";
import {
  analyzePrompt,
  followUpPrompt,
  isResearchAssessment,
  oneTeam,
  paperTradeChips,
  predictionMarketsPrompt,
  researchFurtherPrompt,
  whatWouldChangePrompt,
  type MatchupBrief,
  type PredictionMarketResult,
  type ResearchDossier,
  type SlateResult,
} from "./slate-card-core.ts";
import {
  analysisCard,
  dailyBriefCard,
  paperPortfolioCard,
  paperTradeCard,
  simulationCard,
  type AnalysisResult,
  type DailyBriefResult,
  type PaperPortfolioResult,
  type PaperTradeResult,
  type SimulationResult,
} from "./agent-cards.ts";

/**
 * Phase 8 / A-043 — cards that offer the user an action (the preview's
 * Confirm button) send through the same path as typing: the user's own
 * message "confirm" is the only thing the server accepts as consent.
 */
/** True inside the latest reply: only there can a preview still be acted on. */
const LatestReplyContext = createContext(false);

/** The names of the conversation's games and markets, for results that carry only ids. */
const KnownNamesContext = createContext(NO_NAMES);

const AgentActionsContext = createContext<{
  send: (text: string) => void;
  /** SEC-011 — "confirm" bound to the preview card the button sits on. */
  confirm: (previewId: string | undefined) => void;
  busy: boolean;
}>({
  send: () => undefined,
  confirm: () => undefined,
  busy: false,
});

/**
 * "Your Sports Agent" — a free-form conversational agent on a Circle wallet.
 *
 * The user types in the global "Ask Mantua" bar (App.tsx forwards it via the
 * `mantua:agent-input` event). Each turn streams from `POST /api/agent/chat`:
 * assistant text tokens arrive live, and tool steps (swap / send / portfolio /
 * market data) render as result cards as the server executes them on the
 * Circle wallet. There are no forms: reads run as the agent goes, and every
 * money-moving action is previewed in the chat and executed only after the
 * user replies "confirm" (Phase 8 execution gate, D-114).
 *
 * Task 069 (V-009): a message that arrived by microphone is sent with
 * `source: "voice"`, and the server then refuses to mint a confirmation
 * from that turn. Speech can ask for anything and preview anything; only a
 * press can be the last step before money moves.
 */

interface Props {
  onClose: () => void;
  /** Command forwarded from another panel — auto-sent once on mount. */
  initialMessage?: string;
  /** Task 069 (V-009) — that command was spoken, not typed. */
  initialSpoken?: boolean;
  /** Window controls of the floating assistant, beside "New chat". */
  headerRight?: ReactNode;
}

interface UserMsg {
  id: string;
  role: "user";
  text: string;
}
interface AssistantMsg {
  id: string;
  role: "assistant";
  /** The message this reply answers: it orders the reply's charts (Task 120). */
  question?: string;
  text: string;
  steps: ToolStep[];
  /** Text and tools in arrival order — what the bubble renders. */
  parts: MessagePart[];
  streaming: boolean;
  failed?: string;
}
type Msg = UserMsg | AssistantMsg;

/**
 * The agent page's six starter prompts (owner, 2026-12-13: these chips are
 * the only starters here; the analyst's six workflow cards are no longer
 * repeated on this page, and everything they asked for still works typed).
 * `message` is what actually gets sent when the chip is clicked. Every chip is something the agent does for an NFL prediction
 * market: the wallet, the brief, today's markets, a recommendation, a
 * thesis on a game the user names, and a hedge review. Nothing here moves money without
 * the preview → "confirm" protocol on the server.
 */
const SUGGESTIONS: { label: string; message: string; fill?: boolean }[] = [
  { label: "Create / Manage Agent", message: "Create and manage agent wallet" },
  {
    label: "Daily Brief",
    message:
      "Give me my daily briefing: my agent wallet, open positions and P&L, and today's NFL " +
      "slate with anything worth trading. Keep it tight — headline numbers and takeaways, " +
      "not a play-by-play.",
  },
  { label: "Today's NFL markets", message: "Show me today's NFL markets with live prices." },
  {
    label: "Recommend a bet",
    message: "Evaluate today's NFL matchups and recommend a bet, with the evidence and risks.",
  },
  // Owner, 2026-12-14: "Build a thesis" in place of "My positions". The game
  // is the user's to name, so the prompt goes to the dock to complete.
  {
    label: "Build a thesis",
    message:
      "Take a deeper look at [GAME]. Research this matchup and tell me whether the current YES " +
      "and NO prices appear consistent with the available evidence. Separate what the evidence " +
      "establishes from what is uncertain, and tell me what information would change the thesis.",
    fill: true,
  },
  {
    label: "Hedge my exposure",
    message: "Review my open positions and suggest a hedge — preview it first.",
  },
];

const TOOL_VERB: Record<string, string> = {
  mantua_slate_intelligence: "Reading the slate",
  mantua_prediction_market_prices: "Reading Polymarket and Kalshi",
  mantua_compare_platforms: "Comparing Mantua, Polymarket and Kalshi",
  mantua_social_posts: "Reading X and Reddit",
  mantua_research_further: "Researching further",
  get_portfolio: "Reading portfolio",
  manage_wallet: "Checking wallet",
  send: "Sending tokens",
  get_sports_slate: "Reading today's games",
  mantua_search_markets: "Finding markets",
  mantua_get_market: "Reading the market",
  mantua_analyze_market: "Analyzing the matchup",
  mantua_simulate_trade: "Simulating the trade",
  mantua_preview_action: "Preparing the preview",
  mantua_execute_trade: "Placing the trade",
  mantua_sell_position: "Selling the position",
  mantua_get_position: "Reading the position",
  mantua_get_portfolio: "Reading the portfolio",
  mantua_get_performance: "Reading the track record",
  mantua_daily_brief: "Assembling the brief",
  mantua_get_policy: "Reading your policy",
};

let seq = 0;
const uid = () => {
  seq += 1;
  return `m${String(seq)}`;
};

export function CircleAgentChat({ onClose, initialMessage, initialSpoken, headerRight }: Props) {
  const agent = useAgentPortfolio();
  const chainId = ARC_CHAIN_ID;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState(NO_NAMES);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const patchAssistant = useCallback((id: string, fn: (m: AssistantMsg) => AssistantMsg) => {
    setMessages((prev) => prev.map((m) => (m.id === id && m.role === "assistant" ? fn(m) : m)));
  }, []);

  const send = useCallback(
    (raw: string, spoken = false, confirmPreviewId?: string) => {
      const text = raw.trim();
      if (!text || busyRef.current) return;

      const assistantId = uid();
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: "user", text },
        {
          id: assistantId,
          role: "assistant",
          question: text,
          text: "",
          steps: [],
          parts: [],
          streaming: true,
        },
      ]);
      setBusy(true);
      busyRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      const onEvent = (ev: AgentChatEvent) => {
        switch (ev.type) {
          case "session":
            sessionIdRef.current = ev.sessionId;
            break;
          case "text":
            patchAssistant(assistantId, (m) => ({
              ...m,
              text: m.text + ev.delta,
              parts: appendText(m.parts, ev.delta),
            }));
            break;
          case "tool_start":
            patchAssistant(assistantId, (m) => ({
              ...m,
              steps: [...m.steps, { id: ev.id, tool: ev.tool, args: ev.args, status: "running" }],
              parts: appendStep(m.parts, ev.id),
            }));
            break;
          case "tool_result":
            setNames((known) => learnNames(learnNamed(known, ev.named), ev.data));
            patchAssistant(assistantId, (m) => ({
              ...m,
              steps: m.steps.map((s) =>
                s.id === ev.id
                  ? {
                      ...s,
                      status: ev.ok ? "ok" : "error",
                      ...(ev.data !== undefined ? { data: ev.data } : {}),
                      ...(ev.error !== undefined ? { error: ev.error } : {}),
                      ...(ev.display ? { display: ev.display } : {}),
                      ...(ev.named ? { named: ev.named } : {}),
                      ...(ev.outcomeUnknown ? { outcomeUnknown: ev.outcomeUnknown } : {}),
                    }
                  : s,
              ),
            }));
            break;
          case "error":
            patchAssistant(assistantId, (m) => ({ ...m, failed: ev.message }));
            break;
          case "done":
            break;
        }
      };

      streamAgentChat(
        {
          message: text,
          sessionId: sessionIdRef.current,
          chainId,
          source: sourceOf(spoken),
          confirmPreviewId,
        },
        onEvent,
        controller.signal,
      )
        .catch((err: unknown) => {
          const msg =
            err instanceof AgentStreamError
              ? err.status === 401
                ? "Please sign in to use the agent."
                : err.message
              : err instanceof DOMException && err.name === "AbortError"
                ? null
                : "The agent connection dropped.";
          if (msg) patchAssistant(assistantId, (m) => ({ ...m, failed: msg }));
        })
        .finally(() => {
          patchAssistant(assistantId, (m) => ({ ...m, streaming: false }));
          setBusy(false);
          busyRef.current = false;
          abortRef.current = null;
        });
    },
    [patchAssistant, chainId],
  );

  // Always call the latest `send` from the window listener (no stale closure).
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  }, [send]);
  useEffect(() => {
    const onInput = (e: Event) => {
      const command = readAgentInput((e as CustomEvent<unknown>).detail);
      if (command.text !== "") sendRef.current(command.text, command.spoken);
    };
    window.addEventListener(AGENT_INPUT_EVENT, onInput);
    return () => {
      window.removeEventListener(AGENT_INPUT_EVENT, onInput);
    };
  }, []);

  // Seed the first turn from a command typed in another panel (App.tsx routes
  // hookless / agent commands here). Fires once on mount; `send` owns its own
  // setState so this stays lint-clean.
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current || !initialMessage) return;
    seededRef.current = true;
    sendRef.current(initialMessage, initialSpoken === true);
  }, [initialMessage, initialSpoken]);

  // Re-ask a question whose answer failed: drop the failed pair, then send it
  // again, so the thread never shows the same question twice.
  const retry = useCallback(
    (text: string) => {
      setMessages((prev) => prev.slice(0, -2));
      send(text);
    },
    [send],
  );

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    sessionIdRef.current = undefined;
    busyRef.current = false;
    setBusy(false);
    setMessages([]);
    setNames(NO_NAMES);
  }, []);

  return (
    <AgentActionsContext.Provider
      value={{
        send,
        confirm: (previewId) => {
          send("confirm", false, previewId);
        },
        busy,
      }}
    >
      <>
        <PanelHeader onNewChat={newChat} right={headerRight} />

        <div className="flex items-center justify-between border-b border-border-soft bg-bg-elev px-4 py-3.5">
          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <Button
                variant="icon"
                size="icon"
                className="h-[26px] w-[26px] rounded-[7px]"
                onClick={newChat}
                aria-label="Back to suggestions"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </Button>
            )}
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              <Bot className="h-4 w-4" aria-hidden /> Your Sports Agent
            </div>
          </div>
          <Button
            variant="icon"
            size="icon"
            className="h-[26px] w-[26px] rounded-[7px]"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>

        {agent.agentAddress && (
          <AgentWalletStrip agent={agent} label={`Agent · ${shortAddr(agent.agentAddress)}`} />
        )}

        <div className="flex flex-1 flex-col gap-3.5 overflow-auto p-4">
          {messages.length === 0 ? (
            <EmptyState onPick={send} disabled={busy} />
          ) : (
            messages.map((m, i) => {
              if (m.role === "user") return <UserBubble key={m.id} text={m.text} />;
              const asked = messages[i - 1];
              const isLast = i === messages.length - 1;
              return (
                <LatestReplyContext.Provider key={m.id} value={isLast}>
                  <KnownNamesContext.Provider value={names}>
                    <AssistantBubble
                      msg={m}
                      {...(isLast &&
                      m.failed &&
                      asked.role === "user" &&
                      !busy &&
                      // Asked again, an action already sent could be placed twice.
                      mayRetry(m.steps)
                        ? {
                            onRetry: () => {
                              retry(asked.text);
                            },
                          }
                        : {})}
                    />
                  </KnownNamesContext.Provider>
                </LatestReplyContext.Provider>
              );
            })
          )}
          <div ref={endRef} />
        </div>
      </>
    </AgentActionsContext.Provider>
  );
}

function AssistantBubble({ msg, onRetry }: { msg: AssistantMsg; onRetry?: () => void }) {
  const showThinking = msg.streaming && msg.text === "" && msg.steps.length === 0;
  // Task 116 — the same read-only charts the analyst shows, from this
  // turn's tool results. `steps` keeps its identity while text streams.
  // Task 120 — the user's message orders them. The cards below keep their
  // own follow-up chips (Task 110), so the charts add none here.
  const visuals = useMemo(
    () => visualizationsForSteps(msg.steps, msg.question),
    [msg.steps, msg.question],
  );
  return (
    <div className="flex flex-col gap-2.5 self-stretch">
      {showThinking && (
        <div className="flex items-center gap-2">
          <Spinner agent />
          <span className="text-[13px] text-text-dim">Thinking…</span>
        </div>
      )}

      {msg.parts.map((part, i) => {
        if (part.kind === "step") {
          const step = msg.steps.find((s) => s.id === part.id);
          if (!step) return null;
          const charts = visuals.get(step.id);
          if (!charts) return <StepCard key={part.id} step={step} charted={false} />;
          return (
            <div key={part.id} className="flex min-w-0 flex-col gap-2.5">
              <StepVisualizations items={charts} />
              <StepCard step={step} charted />
            </div>
          );
        }
        const last = i === msg.parts.length - 1;
        return (
          <div
            key={`text-${String(i)}`}
            className="max-w-[92%] whitespace-pre-wrap text-[13px] leading-[1.55] text-text"
          >
            <RichText text={part.text} />
            {msg.streaming && last && <Caret />}
          </div>
        );
      })}
      {/* T-022: the agent's read is an estimate, never a certainty. */}
      {!msg.streaming && msg.text && <PredictionNote className="max-w-[92%]" />}

      {msg.failed && (
        <Banner tone="error" icon="⊘" title="Something went wrong">
          {msg.failed}
          {onRetry && (
            <div className="mt-2">
              <Button variant="ghost" className="px-3" onClick={onRetry}>
                Try again
              </Button>
            </div>
          )}
        </Banner>
      )}
    </div>
  );
}

function StepCard({ step, charted }: { step: ToolStep; charted: boolean }) {
  // Data reads are source pills (provider · category · cost), not cards —
  // except the structured responses, which render as cards (Task 110), and
  // a read the model was not given, whose result is shown under its pill.
  // Task 117 — a result is checked before its card reads it: one that is
  // missing a part its card needs says so in a line, and none can take the
  // panel down.
  const view = stepView(step);
  switch (view.kind) {
    case "pill":
      return (
        <>
          <SourcePill tool={step.tool} status={step.status} />
          {view.facts && <StepFacts step={step} charted={charted} />}
          {/* No game found, or a read that failed: the model may not know it. */}
          {step.display === "card" && step.status === "error" && step.error && (
            <p data-testid="source-error" className="text-[12px] text-text-dim">
              {step.error}
            </p>
          )}
        </>
      );
    case "running":
      return (
        <div className="flex items-center gap-2">
          <Spinner agent />
          <span className="text-[12px] text-text-dim">{TOOL_VERB[step.tool] ?? "Working"}…</span>
        </div>
      );
    case "error": {
      const failure = stepFailure(step, TOOL_VERB[step.tool]);
      return (
        <Banner
          tone={failure.tone}
          icon={failure.tone === "warn" ? "…" : "⊘"}
          title={failure.title}
        >
          {failure.text}
          {step.outcomeUnknown && <StepGames step={step} />}
        </Banner>
      );
    }
    case "facts":
      return <StepFacts step={step} charted={charted} />;
    case "unreadable":
      return <UnreadableResult />;
    case "nothing":
      return null;
    case "card":
      return (
        <CardBoundary key={step.id} tool={step.tool}>
          <ResultCard step={step} />
        </CardBoundary>
      );
  }
}

/** The games a step was about, for a reader who has to look one up. */
function StepGames({ step }: { step: ToolStep }) {
  return gamesNamed(step.named).map((g) => (
    <div key={g} className="mt-1 font-medium">
      {g}
    </div>
  ));
}

const NONE_ASKED: readonly string[] = [];

/** What a fact card of this chat ends with: its Confirm button, its transaction. */
const factFooter = (card: FactCard): ReactNode => (
  <>
    {card.confirm && <ConfirmRow {...card.confirm} />}
    {card.tx && (
      <TxRow
        hash={card.tx.hash}
        {...(card.tx.explorerUrl === null ? {} : { explorerUrl: card.tx.explorerUrl })}
      />
    )}
  </>
);

/** A result the model did not read, as the home chat draws one. */
function StepFacts({ step, charted }: { step: ToolStep; charted: boolean }) {
  const names = useContext(KnownNamesContext);
  const known = useMemo(
    () => ({ names, args: argsWithNamed(step.args, step.named) }),
    [names, step.args, step.named],
  );
  return (
    <StepResultCard
      step={step}
      charted={charted}
      asked={NONE_ASKED}
      onAsk={undefined}
      known={known}
      footer={factFooter}
    />
  );
}

/** One checked result as its card. A component, so a render error is the boundary's to catch. */
function ResultCard({ step }: { step: ToolStep }) {
  const names = useContext(KnownNamesContext);
  // The model did not read a flagged result, so its card says the rest too.
  const flagged = step.display === "card";
  const rest = flagged
    ? cardDetail(step.tool, step.data, names, argsWithNamed(step.args, step.named))
    : null;
  const detail = rest && (
    <div data-testid="card-detail" className="flex min-w-0 flex-col gap-2.5">
      <FactBody card={rest} />
    </div>
  );
  const first = DETAIL_FIRST.has(step.tool);
  // Tools without a meaningful result view render nothing — the assistant's
  // text already narrates the outcome, so an empty "Done." card is noise.
  const content = renderResult(
    flagged ? { ...step, data: withNames(step.tool, step.data, names) } : step,
    first ? detail : null,
    names,
  );
  if (content === null) return null;
  return (
    <div className="rounded-md border border-border-soft bg-bg-elev p-3.5">
      {content}
      {!first && detail && <div className="mt-3">{detail}</div>}
    </div>
  );
}

// ── Result renderers (read-only views of the server tool results) ──

interface SendData {
  txHash: string;
  explorerUrl: string;
  amount: string;
  symbol: string;
  to: string;
}
interface PortfolioData {
  address: string;
  balances: { symbol: string; balance: string; usdValue: number }[];
}
interface WalletData {
  address: string;
  dailyCapUsd: string | number;
  status: string;
}

function fmtNum(s: string): string {
  const n = Number(s);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 6 }) : s;
}

/**
 * Task 110 — contextual follow-ups: each chip sends its prompt through the
 * same path as typing. Only the latest reply is actionable, like the
 * preview's Confirm; an earlier reply keeps its text and loses the chips.
 */
function ActionChips({ prompts }: { prompts: { label: string; text: string }[] }) {
  const { send, busy } = useContext(AgentActionsContext);
  const live = useContext(LatestReplyContext);
  if (!live || prompts.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="action-chips">
      {prompts.map((p) => (
        <button
          key={p.text}
          type="button"
          disabled={busy}
          onClick={() => {
            send(p.text);
          }}
          className="min-h-9 rounded-full border border-border-soft px-3 py-1 text-left text-[12px] text-text-dim cursor-pointer transition-colors hover:border-accent hover:text-text disabled:cursor-default disabled:opacity-50 md:min-h-0"
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function ConfirmRow({
  label,
  previewId,
}: {
  label: string;
  previewId?: string | null | undefined;
}) {
  const { confirm, busy } = useContext(AgentActionsContext);
  const live = useContext(LatestReplyContext);
  // An earlier preview is history: the button goes, the rows stay.
  if (!live) return null;
  return (
    <div className="flex items-center justify-between gap-3 pt-1">
      <span className="text-[11px] text-text-mute">
        Reply &quot;confirm&quot; or press the button — nothing runs until you do.
      </span>
      <Button
        size="sm"
        className="h-11 shrink-0 px-4 md:h-8"
        disabled={busy}
        onClick={() => {
          confirm(previewId ?? undefined);
        }}
      >
        {label}
      </Button>
    </div>
  );
}

/** Why a preview has no Confirm button. */
function NoConfirm({ why }: { why: string }) {
  return (
    <p data-testid="confirm-refused" className="text-[12.5px] leading-relaxed text-yellow">
      {why}
    </p>
  );
}

/**
 * @param detail what a preview's reader must see before its Confirm button
 * @param names the conversation's games and markets
 */
function renderResult(step: ToolStep, detail: ReactNode, names: KnownNames): ReactNode {
  // The model did not read a flagged result: its card alone says what is
  // confirmed, and a chip, which the model reads, names one team of a game.
  const flagged = step.display === "card";
  const refused = flagged ? confirmRefusal(step.tool, step.data, names) : null;
  const asked = (matchup: string): string => (flagged ? oneTeam(matchup) : matchup);
  const paper = (matchup: string): string | null => (flagged ? null : matchup);
  switch (step.tool) {
    case "mantua_simulate_trade": {
      const sim = step.data as SimulationResult;
      const c = simulationCard(
        sim,
        flagged
          ? (namedSide(names, sim.providerEventId, sim.outcomeIndex)?.side ?? "one side")
          : undefined,
      );
      return (
        <div className="flex flex-col gap-2">
          <Heading>Preview · {c.title}</Heading>
          {detail}
          <DetailRows rows={c.rows} />
          {c.blockers.length > 0 && (
            <Banner tone="error" icon="⊘" title="Not executable">
              {c.blockers.join(" ")}
            </Banner>
          )}
          {c.canConfirm && refused !== null && <NoConfirm why={refused} />}
          {c.canConfirm && refused === null && (
            <ConfirmRow
              label="Confirm trade"
              previewId={(step.data as { previewId?: string }).previewId}
            />
          )}
        </div>
      );
    }
    case "mantua_paper_trade": {
      const c = paperTradeCard(step.data as PaperTradeResult);
      return (
        <div className="flex flex-col gap-2" data-testid="paper-trade-card">
          <Heading>{c.title}</Heading>
          {c.refused ? (
            <>
              <Banner tone="warn" icon="⊘" title="Not recorded">
                {c.refused}
              </Banner>
              {c.comparables.length > 0 && (
                <div data-testid="paper-comparable-markets" className="flex flex-col gap-1">
                  <div className="text-[11px] text-text-mute">Comparable markets</div>
                  <DetailRows rows={c.comparables} />
                </div>
              )}
            </>
          ) : (
            <>
              <DetailRows rows={c.rows} />
              {c.comparables.length > 0 && (
                <div data-testid="paper-comparable-markets" className="flex flex-col gap-1">
                  <div className="text-[11px] text-text-mute">Comparable markets</div>
                  <DetailRows rows={c.comparables} />
                </div>
              )}
              {c.sourceNote && (
                <div className="text-[11px] leading-relaxed text-text-dim">{c.sourceNote}</div>
              )}
              {c.disclosure && (
                <div data-testid="paper-disclosure" className="text-[11px] font-medium text-text">
                  {c.disclosure}
                </div>
              )}
              {c.thesis && (
                <div className="text-[12px] leading-relaxed text-text-dim">
                  <span className="text-text-mute">Thesis · </span>
                  {c.thesis}
                </div>
              )}
              <div className="text-[11px] text-text-mute">
                Simulated — no USDC moved, nothing onchain. Paper results stay apart from the agent
                wallet&apos;s real positions.
              </div>
            </>
          )}
        </div>
      );
    }
    case "mantua_get_paper_portfolio": {
      const c = paperPortfolioCard(step.data as PaperPortfolioResult);
      return (
        <div className="flex flex-col gap-2" data-testid="paper-portfolio-card">
          <Heading>{c.title}</Heading>
          {c.empty ? (
            <div className="text-[13px] text-text-dim">
              No paper portfolio yet — the first paper trade opens one from a snapshot of your
              wallet&apos;s USDC.
            </div>
          ) : (
            <>
              <DetailRows rows={c.rows} />
              {c.positions.length > 0 && <DetailRows rows={c.positions} />}
            </>
          )}
        </div>
      );
    }
    case "mantua_preview_action": {
      const d = step.data as { tool: string; summary: string; previewId?: string };
      return (
        <div className="flex flex-col gap-2">
          <Heading>Preview · {flagged ? actionTitle(d.tool) : d.tool.replace(/_/g, " ")}</Heading>
          {detail ??
            (flagged ? null : <div className="text-[13px] text-text-dim">{d.summary}</div>)}
          {refused === null ? (
            <ConfirmRow label="Confirm" previewId={d.previewId} />
          ) : (
            <NoConfirm why={refused} />
          )}
        </div>
      );
    }
    case "mantua_execute_trade":
    case "mantua_sell_position": {
      const d = step.data as {
        txHash: string;
        explorer: string;
        received: string;
        marketId: string;
        status?: string;
      };
      // Task 117 — submitted, outcome unknown (a receipt timeout): not a
      // success. A green "Bought" receipt here would claim a fill that has
      // not confirmed.
      if (d.status === "pending") {
        return (
          <div className="flex flex-col gap-2" data-testid="trade-pending">
            <Banner tone="warn" icon="…" title="Submitted, not confirmed yet">
              The trade was sent and will settle on its own. It is not placed again while it
              settles.
              {flagged && <StepGames step={step} />}
            </Banner>
            {d.txHash ? <TxRow hash={d.txHash} explorerUrl={d.explorer} /> : null}
          </div>
        );
      }
      return (
        <Success
          title={
            step.tool === "mantua_execute_trade" ? `Bought ${d.received}` : `Sold for ${d.received}`
          }
          detail="Executed through your agent wallet after your confirm."
          txHash={d.txHash}
          explorerUrl={d.explorer}
        />
      );
    }
    case "mantua_slate_intelligence": {
      const slate = step.data as SlateResult;
      if (slate.status !== "ok") return null;
      return (
        <SlateCard
          slate={slate}
          chips={
            <ActionChips
              prompts={slate.followUps.map((t) => ({
                label: t,
                text: flagged ? followUpPrompt(t) : t,
              }))}
            />
          }
          analyzeChip={(matchup) => (
            <ActionChips
              prompts={[{ label: "Analyze this matchup", text: analyzePrompt(asked(matchup)) }]}
            />
          )}
          researchChip={(matchup) => (
            <ActionChips
              prompts={[
                { label: "Research this further", text: researchFurtherPrompt(asked(matchup)) },
              ]}
            />
          )}
        />
      );
    }
    case "mantua_prediction_market_prices": {
      const result = step.data as PredictionMarketResult;
      if (result.status !== "ok") return null;
      const first =
        result.games.find((g) => g.polymarket?.comparison === "pregame") ?? result.games.at(0);
      const prompts = [
        {
          label: "Compare the slate with Mantua",
          text: "Analyze today's slate and compare it against Polymarket and Kalshi.",
        },
        ...(first
          ? [
              {
                label: `Venues on ${first.matchup}`,
                text: predictionMarketsPrompt(asked(first.matchup)),
              },
            ]
          : []),
      ];
      return <PredictionMarketCard result={result} chips={<ActionChips prompts={prompts} />} />;
    }
    case "mantua_social_posts":
      return <SocialPostsCard result={step.data as SocialPostsResult} />;
    case "mantua_research_further": {
      const dossier = step.data as ResearchDossier;
      if (dossier.status !== "ok") return null;
      const prompts = [
        { label: "Re-run the analysis", text: analyzePrompt(asked(dossier.matchup)) },
        ...paperTradeChips(dossier.brief.decision, paper(dossier.matchup)),
      ];
      return <ResearchDossierCard dossier={dossier} chips={<ActionChips prompts={prompts} />} />;
    }
    case "mantua_analyze_market": {
      const raw = step.data as { status?: string; brief?: MatchupBrief } & AnalysisResult;
      if (raw.status !== "ok") return null;
      if (raw.brief) {
        const matchup = `${raw.side === "home" ? raw.opponent : raw.team} @ ${
          raw.side === "home" ? raw.team : raw.opponent
        }`;
        const prompts = [
          // Task 112 — Research further is a workflow: the chip runs it.
          ...(isResearchAssessment(raw.brief.decision.assessment)
            ? [{ label: "Research this further", text: researchFurtherPrompt(asked(matchup)) }]
            : []),
          ...paperTradeChips(raw.brief.decision, paper(matchup)),
          {
            label: "What would change this read?",
            text: whatWouldChangePrompt(asked(matchup)),
          },
        ];
        return (
          <MatchupBriefCard
            team={raw.team}
            opponent={raw.opponent}
            brief={raw.brief}
            chips={<ActionChips prompts={prompts} />}
          />
        );
      }
      const c = analysisCard(raw);
      return (
        <div className="flex flex-col gap-2">
          <Heading>{c.title}</Heading>
          <div className="text-[13px] text-text-dim">{c.headline}</div>
          <DetailRows rows={c.evidence} />
          {c.risks.length > 0 && (
            <div className="text-[11px] text-text-mute">Risks: {c.risks.join(" · ")}</div>
          )}
          <div className="text-[12px] font-medium">{c.action}</div>
        </div>
      );
    }
    case "mantua_simulate_basket": {
      const d = step.data as {
        legs: BasketPreviewLeg[];
        totalUsdc: number;
        budgetUsdc: number | null;
        executable: boolean;
        previewId?: string | null;
      };
      return (
        <BasketPreviewCard
          legs={d.legs}
          totalUsdc={d.totalUsdc}
          budgetUsdc={d.budgetUsdc}
          detail={detail}
          exact={flagged}
          approve={
            !d.executable ? null : refused === null ? (
              <ConfirmRow label="Approve" previewId={d.previewId} />
            ) : (
              <NoConfirm why={refused} />
            )
          }
        />
      );
    }
    case "mantua_execute_basket": {
      const d = step.data as {
        legs: BasketFillLeg[];
        placedUsdc: number;
        requestedUsdc: number;
        leftoverUsdc: number;
      };
      const said = typeof step.args["budgetUsdc"] === "number" ? step.args["budgetUsdc"] : null;
      // A flagged step's arguments hold no budget; what was placed and what is left make it up.
      const budget = flagged ? Math.round((d.placedUsdc + d.leftoverUsdc) * 100) / 100 : said;
      return (
        <BasketFillsCard
          legs={d.legs}
          placedUsdc={d.placedUsdc}
          requestedUsdc={d.requestedUsdc}
          leftoverUsdc={d.leftoverUsdc}
          exact={flagged}
          budgetUsdc={budget}
        />
      );
    }
    case "mantua_compare_markets": {
      const d = step.data as { budgetUsdc?: number | null; rows?: SummaryRow[] };
      return <SummaryCard budgetUsdc={d.budgetUsdc ?? null} rows={d.rows ?? []} />;
    }
    case "mantua_daily_brief": {
      const c = dailyBriefCard(step.data as DailyBriefResult);
      return (
        <div className="flex flex-col gap-2">
          <Heading>Daily Brief</Heading>
          <DetailRows rows={c.rows} />
          {c.markets.length > 0 && (
            <>
              <div className="text-[11px] uppercase tracking-wide text-text-mute">
                Markets worth a look
              </div>
              <DetailRows rows={c.markets} />
            </>
          )}
        </div>
      );
    }
    case "mantua_get_performance": {
      const d = step.data as {
        totals: {
          realizedPnlUsd: number;
          winRate: number | null;
          wins: number;
          losses: number;
          voided: number;
          openMarkets: number;
          openCostUsd: number;
        };
      };
      const t = d.totals;
      return (
        <div className="flex flex-col gap-2">
          <Heading>Track record</Heading>
          <DetailRows
            rows={[
              {
                label: "Realized P&L",
                value: `${t.realizedPnlUsd >= 0 ? "+" : ""}$${t.realizedPnlUsd.toFixed(2)}`,
              },
              {
                label: "Win rate",
                value:
                  t.winRate === null
                    ? "no resolved markets yet"
                    : `${(t.winRate * 100).toFixed(0)}% (${String(t.wins)}-${String(t.losses)}${t.voided ? `, ${String(t.voided)} void` : ""})`,
              },
              {
                label: "Open",
                value: `${String(t.openMarkets)} markets · $${t.openCostUsd.toFixed(2)} at risk`,
              },
            ]}
          />
        </div>
      );
    }
    case "mantua_get_portfolio": {
      const d = step.data as PortfolioData & {
        marketTotals: { count: number; valueUsd: number; pnlUsd: number };
      };
      return (
        <div className="flex flex-col gap-2">
          <Heading>Agent portfolio</Heading>
          <DetailRows
            rows={[
              ...d.balances.map((b) => ({
                label: b.symbol,
                value: `${fmtNum(b.balance)}${b.usdValue ? ` · $${b.usdValue.toFixed(2)}` : ""}`,
              })),
              {
                label: "Sports positions",
                value: `${String(d.marketTotals.count)} · $${d.marketTotals.valueUsd.toFixed(2)} · P&L ${d.marketTotals.pnlUsd >= 0 ? "+" : ""}$${d.marketTotals.pnlUsd.toFixed(2)}`,
              },
            ]}
          />
        </div>
      );
    }
    case "mantua_search_markets": {
      const d = step.data as {
        rows: {
          matchup: string;
          status: string;
          homeWinProbabilityBps: number | null;
          liveOdds: boolean;
        }[];
      };
      if (d.rows.length === 0) return null;
      return (
        <div className="flex flex-col gap-2">
          <Heading>Markets</Heading>
          <DetailRows
            rows={d.rows.slice(0, 8).map((r) => ({
              label: r.status.toUpperCase(),
              value: `${r.matchup} · home ${r.homeWinProbabilityBps === null ? "—" : `${(r.homeWinProbabilityBps / 100).toFixed(1)}%`}${r.liveOdds ? " (pool)" : ""}`,
            }))}
          />
        </div>
      );
    }
    case "send": {
      const d = step.data as SendData;
      return (
        <Success
          title={`Sent ${fmtNum(d.amount)} ${d.symbol}`}
          detail={`To ${shortAddr(d.to)}`}
          txHash={d.txHash}
          explorerUrl={d.explorerUrl}
        />
      );
    }
    case "get_portfolio": {
      const d = step.data as PortfolioData;
      return (
        <div className="flex flex-col gap-2">
          <Heading>Agent wallet balances</Heading>
          <DetailRows
            rows={d.balances.map((b) => ({
              label: b.symbol,
              value: `${fmtNum(b.balance)}${b.usdValue ? ` · $${b.usdValue.toFixed(2)}` : ""}`,
            }))}
          />
        </div>
      );
    }
    case "manage_wallet": {
      const d = step.data as WalletData;
      return (
        <div className="flex flex-col gap-2">
          <Heading>Agent wallet</Heading>
          <DetailRows
            rows={[
              { label: "Address", value: shortAddr(d.address) },
              { label: "Daily cap", value: `$${String(d.dailyCapUsd)}` },
              { label: "Status", value: d.status },
            ]}
          />
        </div>
      );
    }
    case "get_user_wallet": {
      const d = step.data as {
        connected: boolean;
        address?: string;
        balances?: { symbol: string; balance: string; usdValue: number }[];
      };
      if (!d.connected) {
        return <span className="text-[12px] text-text-dim">No wallet connected.</span>;
      }
      return (
        <div className="flex flex-col gap-2">
          <Heading>Your wallet balances</Heading>
          <DetailRows
            rows={(d.balances ?? []).map((b) => ({
              label: b.symbol,
              value: `${fmtNum(b.balance)}${b.usdValue ? ` · $${b.usdValue.toFixed(2)}` : ""}`,
            }))}
          />
        </div>
      );
    }
    default:
      return null;
  }
}

function Heading({ children }: { children: ReactNode }) {
  return <div className="text-[13px] font-semibold">{children}</div>;
}

function Success({
  title,
  detail,
  txHash,
  explorerUrl,
}: {
  title: string;
  detail?: string;
  txHash: string;
  explorerUrl: string;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <Banner tone="success" icon={<Check className="h-3.5 w-3.5" aria-hidden />} title={title}>
        {detail ?? "Executed through your agent wallet."}
      </Banner>
      <TxRow hash={txHash} explorerUrl={explorerUrl} />
    </div>
  );
}

function EmptyState({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <div className="flex flex-col gap-3.5">
      <div className="text-[13px] leading-[1.6] text-text-dim">
        Hi, I'm your Mantua sport agent (Circle Wallet). Tell me what to do in plain language and
        I'll handle it: check your agent wallet and balances, evaluate today's NFL matchups, place
        or exit a bet, or review your positions and P&amp;L. Reads happen as we go; anything that
        moves money is previewed first and runs only after you reply &quot;confirm&quot;, within
        your daily spending cap.
      </div>
      <div className="flex flex-nowrap gap-2 overflow-x-auto pb-0.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s.label}
            type="button"
            disabled={disabled}
            data-testid="agent-starter-prompt"
            onClick={() => {
              if (s.fill) {
                window.dispatchEvent(new CustomEvent("mantua:dock-prefill", { detail: s.message }));
              } else {
                onPick(s.message);
              }
            }}
            className="min-h-11 flex-shrink-0 cursor-pointer whitespace-nowrap rounded-full border border-border-soft bg-chip px-4 py-1.5 text-[13px] text-text-dim disabled:cursor-default disabled:opacity-50 md:min-h-0 md:px-3 md:text-[12px]"
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
