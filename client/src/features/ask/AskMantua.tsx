import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, MessageCircle, Minimize2, Minus, X } from "lucide-react";
import { AgentPanel, AnalyzePanel } from "@/app-lazy.ts";
import { ErrorBoundary } from "@/components/ErrorBoundary.tsx";
import { InputBar } from "@/components/shell/InputBar.tsx";
import { PanelLoading } from "@/components/shell/PanelLoading.tsx";
import { agentInputEvent } from "@/features/voice/spoken-command.ts";
import { askReady } from "./ask-bus.ts";
import { introSeen, markIntroSeen } from "./ask-context.ts";
import type { AskState, AskView } from "./ask-state.ts";

interface Props {
  state: AskState;
  onOpen: () => void;
  /** Minimize to the launcher; the conversations and the draft are kept. */
  onClose: () => void;
  onToggleMaximized: () => void;
  onView: (view: AskView) => void;
  /** The Sports Agent conversation exists only for a signed-in account. */
  showAgent: boolean;
  /** Changes with the account, so one account never sees another's chat. */
  accountKey: string;
  /** The signed-in account has confirmed its age and the Terms. */
  cleared: boolean;
  onSubmit: (text: string, spoken?: boolean) => void;
  placeholder?: string | undefined;
  /** What the page behind offers the assistant (see ask-context.ts). */
  context?: { label: string; cta: string } | null | undefined;
  onContext?: (() => void) | undefined;
}

/** This browser's storage, or null where there is none (private mode). */
function introStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const VIEWS: { id: AskView; label: string }[] = [
  { id: "analyze", label: "Research" },
  { id: "agent", label: "Sports Agent" },
];

/** The account key of a visitor who has not signed in. */
export const SIGNED_OUT = "signed-out";

/**
 * The floating Ask Mantua assistant: a labeled launcher in the bottom
 * right corner of every page, and the panel it opens. The panel holds the
 * two conversations the app already had (the research analyst and the
 * signed-in Sports Agent) and the one input, with the microphone, that
 * used to sit at the bottom of every page. Nothing here is a second
 * chatbot: the same panels, streams and command router are reused.
 *
 * A phone gets the panel full screen; a desktop gets a 440 px panel that
 * can be maximized. Minimizing hides the panel without unmounting it, so
 * messages, the draft and the conversation in front are all still there.
 */
export function AskMantua({
  state,
  onOpen,
  onClose,
  onToggleMaximized,
  onView,
  showAgent,
  accountKey,
  cleared,
  onSubmit,
  placeholder,
  context,
  onContext,
}: Props) {
  // The one-time introduction: shown beside the launcher until the user
  // dismisses it or opens the assistant, then never again in this browser.
  const [introPending, setIntroPending] = useState(() => !introSeen(introStorage()));
  const opened = state.used.length > 0;
  const showIntro = introPending && !opened;
  useEffect(() => {
    if (opened) markIntroSeen(introStorage());
  }, [opened]);

  const panelRef = useRef<HTMLElement | null>(null);
  const launcherRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(state.open);

  // Opening puts the cursor in the input; minimizing hands focus back to
  // the launcher. A panel restored open by a reload takes no focus.
  useEffect(() => {
    if (state.open === wasOpen.current) return;
    wasOpen.current = state.open;
    if (state.open) {
      panelRef.current?.querySelector<HTMLInputElement>('[data-testid="command-input"]')?.focus();
      return;
    }
    // After the key that closed the panel has finished: focusing the
    // launcher inside an Enter keydown would let the same press click it
    // and open the panel again.
    const timer = setTimeout(() => {
      launcherRef.current?.focus();
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [state.open]);

  // A visitor's unsent text goes with them into their account; an account's
  // is cleared when it signs out or another takes its place.
  const [drafts, setDrafts] = useState({ account: accountKey, count: 0 });
  if (drafts.account !== accountKey) {
    const kept = drafts.account === SIGNED_OUT;
    setDrafts({ account: accountKey, count: drafts.count + (kept ? 0 : 1) });
  }

  const controls = (
    <>
      <button
        type="button"
        onClick={onToggleMaximized}
        aria-label={state.maximized ? "Restore panel size" : "Maximize panel"}
        aria-pressed={state.maximized}
        data-testid="ask-maximize"
        className={`hidden md:inline-flex ${CONTROL}`}
      >
        {state.maximized ? (
          <Minimize2 className="h-3.5 w-3.5" />
        ) : (
          <Maximize2 className="h-3.5 w-3.5" />
        )}
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label="Minimize Ask Mantua"
        data-testid="ask-minimize"
        className={`inline-flex ${CONTROL}`}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
    </>
  );

  const size = state.maximized
    ? "md:inset-4"
    : "md:inset-auto md:bottom-4 md:right-4 md:h-[80vh] md:max-h-[calc(100vh-2rem)] md:w-[440px]";

  return (
    <>
      {!state.open && (
        <button
          ref={launcherRef}
          type="button"
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-expanded={false}
          aria-describedby={showIntro ? "ask-mantua-intro" : undefined}
          data-testid="ask-mantua-launcher"
          className="fixed right-4 bottom-[max(16px,env(safe-area-inset-bottom))] z-30 inline-flex h-12 items-center gap-2 rounded-full border-none bg-accent px-4 text-[14px] font-semibold text-white shadow-lg shadow-black/30 cursor-pointer hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <MessageCircle className="h-5 w-5" aria-hidden />
          Ask Mantua
        </button>
      )}
      {showIntro && !state.open && (
        <div
          id="ask-mantua-intro"
          role="note"
          data-testid="ask-mantua-intro"
          className="fixed right-4 bottom-[calc(max(16px,env(safe-area-inset-bottom))+60px)] z-30 flex w-[min(280px,calc(100vw-32px))] items-start gap-2 rounded-md border border-border bg-panel-solid p-3 text-[13px] leading-snug shadow-lg shadow-black/30"
        >
          <p className="min-w-0 flex-1">
            <span className="font-semibold">Ask Mantua</span> lives here. Research today's games or
            type a trade command.
          </p>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => {
              markIntroSeen(introStorage());
              setIntroPending(false);
            }}
            className="-m-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border-none bg-transparent text-text-dim cursor-pointer hover:text-text md:m-0 md:h-6 md:w-6"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {state.used.length > 0 && (
        <section
          ref={panelRef}
          role="dialog"
          aria-label="Ask Mantua"
          data-testid="ask-mantua-panel"
          data-maximized={state.maximized ? "true" : "false"}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onClose();
            }
          }}
          className={`${state.open ? "flex" : "hidden"} fixed inset-0 z-40 flex-col overflow-hidden bg-panel-solid pt-[env(safe-area-inset-top)] md:rounded-lg md:border md:border-border md:pt-0 md:shadow-2xl md:shadow-black/40 ${size}`}
        >
          {showAgent && (
            <div
              role="tablist"
              aria-label="Conversation"
              className="flex gap-1 border-b border-border-soft px-3 pt-2.5 pb-2"
            >
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={state.view === v.id}
                  data-testid={`ask-view-${v.id}`}
                  onClick={() => {
                    onView(v.id);
                  }}
                  className={`min-h-11 rounded-full border-none px-3 text-[13px] md:min-h-9 md:text-[12px] font-medium cursor-pointer ${
                    state.view === v.id ? "bg-chip text-text" : "bg-transparent text-text-dim"
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}
          {state.used.includes("analyze") && (
            <Conversation shown={state.view === "analyze"}>
              <AnalyzePanel onClose={onClose} headerRight={controls} cleared={cleared} />
              <Listening view="analyze" />
            </Conversation>
          )}
          {showAgent && state.used.includes("agent") && (
            <Conversation shown={state.view === "agent"} key={accountKey}>
              <ErrorBoundary onClose={onClose} label="Your agent">
                <AgentPanel onClose={onClose} headerRight={controls} />
                <Listening view="agent" />
              </ErrorBoundary>
            </Conversation>
          )}
          {context && onContext && (
            <div
              data-testid="ask-context"
              className="flex items-center gap-2 border-t border-border-soft px-3 pt-2.5 md:px-5"
            >
              <span className="min-w-0 flex-1 truncate text-[12px] text-text-dim">
                On this page: <span className="text-text">{context.label}</span>
              </span>
              <button
                type="button"
                onClick={onContext}
                className="min-h-11 shrink-0 rounded-full border border-border bg-transparent px-3 text-[12px] font-medium text-text cursor-pointer hover:border-accent md:min-h-8"
              >
                {context.cta}
              </button>
            </div>
          )}
          <InputBar key={drafts.count} onSubmit={onSubmit} placeholder={placeholder} />
        </section>
      )}
    </>
  );
}

const CONTROL =
  "h-11 w-11 md:h-[30px] md:w-[30px] items-center justify-center rounded-xs border border-border bg-transparent text-text-dim cursor-pointer hover:text-text";

/** One conversation's column; kept mounted while the other is in front. */
function Conversation({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <div
      role="tabpanel"
      className={`${shown ? "flex" : "hidden"} min-h-0 flex-1 flex-col overflow-hidden`}
    >
      <Suspense fallback={<PanelLoading />}>{children}</Suspense>
    </div>
  );
}

/**
 * Rendered after a conversation panel, inside its Suspense boundary: its
 * effect runs once the panel is on screen and listening, which is when
 * messages that were waiting for it can be delivered.
 */
function Listening({ view }: { view: AskView }) {
  useEffect(
    () =>
      askReady(view, (text, spoken) => {
        window.dispatchEvent(
          view === "agent"
            ? agentInputEvent({ text, spoken })
            : new CustomEvent("mantua:analyze-input", { detail: text }),
        );
      }),
    [view],
  );
  return null;
}
