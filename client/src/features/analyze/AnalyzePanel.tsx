import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { PanelHeader } from "@/components/shell/PanelHeader.tsx";
import { PanelSubHeader } from "@/components/shell/PanelSubHeader.tsx";
import { appendStep, appendText } from "@/features/agent/message-parts.ts";
import {
  needsInput,
  promptText,
  STARTER_PROMPTS,
  STARTER_PROMPTS_TITLE,
} from "./starter-prompts.ts";
import {
  streamAnalyzeChat,
  AnalyzeStreamError,
  type AnalyzeHistoryTurn,
} from "./analyze-stream.ts";
import { AnalyzeTurnView } from "./AnalyzeTurnView.tsx";
import { questionsAsked, type ChatTurn, type Turn, type UserTurn } from "./analyze-turns.ts";
import { GuestNotice } from "./GuestNotice.tsx";
import { guestAllowance, noteGuestAllowance } from "./guest-allowance.ts";
import {
  loadThread,
  mayContinue,
  questionAwaitingLogin,
  saveThread,
  withoutLastExchange,
  type ThreadOwner,
  type ThreadStorage,
} from "./thread-store.ts";

/** The tab's session storage, or null where there is none (private mode). */
function threadStorage(): ThreadStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Empty-state cards: NFL questions that route through the free-form
 *  analyst stream, which reads the live canonical slate. */

// Ids must not repeat those of a thread restored from an earlier page load.
let seq = 0;
const nextId = () => `t${Date.now().toString(36)}-${String(++seq)}`;

interface AnalyzePanelProps {
  onClose: () => void;
  /** Back affordance — returns to where the user came from (e.g. the home
   *  board after a tap-to-analyze). Falls back to "clear the thread" when
   *  absent. */
  onBack?: () => void;
  /** Original free-form question — seeds the first turn. */
  initialQuestion?: string;
  /** Window controls of the floating assistant, beside "New chat". */
  headerRight?: ReactNode;
  /** The signed-in account may use the app: a question that waited for the
   *  sign-in is asked only once it has confirmed its age and the Terms. */
  cleared: boolean;
}

/**
 * Analyze & Research — a conversational, inline research thread. Each
 * suggestion-card click or typed question appends a turn that streams from
 * the read-only AI analyst (`/api/analyze/chat`).
 *
 * Input comes from the global `<InputBar />`: while this panel is open, App.tsx
 * forwards submissions here via the `mantua:analyze-input` event (so the thread
 * persists instead of remounting per query).
 */
export function AnalyzePanel({
  onClose,
  onBack,
  initialQuestion,
  headerRight,
  cleared,
}: AnalyzePanelProps) {
  const { authenticated, user } = usePrivy();
  const reader: ThreadOwner = authenticated ? (user?.id ?? null) : null;
  const [owner, setOwner] = useState<ThreadOwner>(reader);
  // The thread is kept for the tab, so signing in (which can reload the page
  // or remount this panel) returns to the same conversation.
  const [messages, setMessages] = useState<Turn[]>(() => {
    const storage = threadStorage();
    return storage ? loadThread(storage, reader) : [];
  });
  // A visitor's thread goes with them into their account. An account's never
  // reaches anyone else: it is gone before the next reader's first paint.
  if (owner !== reader) {
    setOwner(reader);
    if (!mayContinue(owner, reader)) setMessages([]);
  }
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    if (authenticated) return;
    let current = true;
    void guestAllowance().then((n) => {
      if (current) setRemaining(n);
    });
    return () => {
      current = false;
    };
  }, [authenticated]);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<Turn[]>(messages);

  useEffect(() => {
    messagesRef.current = messages;
    const storage = threadStorage();
    if (storage) saveThread(storage, owner, messages);
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, owner]);

  const retriedRef = useRef<string | null>(null);

  // Another account's answer still arriving is stopped with its thread.
  const heldFor = useRef<ThreadOwner>(owner);
  useEffect(() => {
    if (!mayContinue(heldFor.current, owner)) {
      abortRef.current?.abort();
      busyRef.current = false;
    }
    if (heldFor.current !== owner) retriedRef.current = null;
    heldFor.current = owner;
  }, [owner]);

  const patch = useCallback((id: string, fn: (t: Turn) => Turn) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  // AI research stream for a free-form question.
  const streamChat = useCallback(
    async (id: string, question: string, history: AnalyzeHistoryTurn[]) => {
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        await streamAnalyzeChat(
          { message: question, history },
          (ev) => {
            if (ev.type === "text") {
              patch(id, (m) =>
                m.role === "chat"
                  ? { ...m, text: m.text + ev.delta, parts: appendText(m.parts, ev.delta) }
                  : m,
              );
            } else if (ev.type === "tool_start") {
              patch(id, (m) =>
                m.role === "chat"
                  ? {
                      ...m,
                      parts: appendStep(m.parts, ev.id),
                      steps: [...m.steps, { id: ev.id, tool: ev.tool, status: "running" }],
                    }
                  : m,
              );
            } else if (ev.type === "tool_result") {
              patch(id, (m) =>
                m.role === "chat"
                  ? {
                      ...m,
                      steps: m.steps.map((st) =>
                        st.id === ev.id
                          ? {
                              ...st,
                              status: ev.ok ? "ok" : "error",
                              data: ev.data,
                              ...(ev.ok && ev.display === "card" ? { display: "card" } : {}),
                            }
                          : st,
                      ),
                    }
                  : m,
              );
            } else if (ev.type === "guest_allowance") {
              noteGuestAllowance(ev.remaining);
              setRemaining(ev.remaining);
            } else if (ev.type === "error") {
              patch(id, (m) => (m.role === "chat" ? { ...m, failed: ev.message } : m));
            }
          },
          ac.signal,
        );
        patch(id, (m) => (m.role === "chat" ? { ...m, streaming: false } : m));
      } catch (err) {
        if (ac.signal.aborted) return;
        const msg =
          err instanceof AnalyzeStreamError
            ? err.status === 503
              ? "Research is unavailable right now."
              : err.message
            : "The analyst hit an unexpected error.";
        // The visitor's questions are used up: surface the message AND open
        // the sign-in in the same beat. The
        // question is kept and asked again once the visitor has signed in.
        const needsLogin = err instanceof AnalyzeStreamError && err.status === 401;
        if (needsLogin) window.dispatchEvent(new Event("mantua:open-login"));
        patch(id, (m) =>
          m.role === "chat"
            ? { ...m, streaming: false, failed: msg, ...(needsLogin ? { needsLogin } : {}) }
            : m,
        );
      }
    },
    [patch],
  );

  // Plain-text history of prior turns, for AI context.
  const buildHistory = useCallback((): AnalyzeHistoryTurn[] => {
    const out: AnalyzeHistoryTurn[] = [];
    for (const m of messagesRef.current) {
      if (m.role === "user") out.push({ role: "user", text: m.text });
      else if (m.text) out.push({ role: "assistant", text: m.text });
    }
    return out;
  }, []);

  const ask = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text || busyRef.current) return;
      busyRef.current = true;

      const history = buildHistory();
      const userTurn: UserTurn = { id: nextId(), role: "user", text };
      const turnId = nextId();
      const chatTurn: ChatTurn = {
        id: turnId,
        role: "chat",
        question: text,
        text: "",
        parts: [],
        steps: [],
        streaming: true,
      };
      setMessages((prev) => [...prev, userTurn, chatTurn]);
      void streamChat(turnId, text, history).finally(() => {
        busyRef.current = false;
      });
    },
    [buildHistory, streamChat],
  );

  // Listen for input forwarded from the global InputBar (App.tsx).
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  }, [ask]);
  useEffect(() => {
    const onInput = (e: Event) => {
      askRef.current((e as CustomEvent<string>).detail);
    };
    window.addEventListener("mantua:analyze-input", onInput);
    return () => {
      window.removeEventListener("mantua:analyze-input", onInput);
    };
  }, []);

  // Seed the first turn once from the route props. `ask` owns its own
  // setState (not called lexically here), so the thread stays lint-clean.
  // A question already in the restored thread is not asked a second time.
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    if (initialQuestion && !questionsAsked(messagesRef.current).includes(initialQuestion.trim())) {
      askRef.current(initialQuestion);
    }
  }, [initialQuestion]);

  // After sign-in, the question that was refused is asked again in
  // place, so the thread continues instead of ending on "log in".
  // Once per question and sign-in: a second refusal stays on screen rather
  // than looping.
  useEffect(() => {
    if (!cleared || !authenticated || busyRef.current) return;
    const question = questionAwaitingLogin(messagesRef.current);
    if (question === null || retriedRef.current === question) return;
    retriedRef.current = question;
    const kept = withoutLastExchange(messagesRef.current);
    messagesRef.current = kept;
    setMessages(kept);
    askRef.current(question);
  }, [authenticated, cleared, messages]);

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    busyRef.current = false;
    setMessages([]);
  }, []);

  // Task 120 — a prompt already asked in this thread is not offered again.
  const asked = useMemo(() => questionsAsked(messages), [messages]);

  return (
    <>
      <PanelHeader onNewChat={newChat} right={headerRight} />
      <PanelSubHeader
        title={STARTER_PROMPTS_TITLE}
        subtitle="Five prompts that take you from finding an opportunity to a managed position. Pick one, or ask anything."
        {...(onBack ? { onBack } : messages.length > 0 ? { onBack: newChat } : {})}
        onClose={onClose}
      />

      <div className="px-5 py-3.5 flex-1 overflow-auto flex flex-col gap-3.5">
        {!authenticated && messages.length === 0 && (
          <GuestNotice turns={messages} remaining={remaining} />
        )}
        {messages.length === 0 ? (
          <EmptyState
            onSend={(text) => {
              ask(text);
            }}
          />
        ) : (
          messages.map((m, i) => (
            <AnalyzeTurnView
              key={m.id}
              turn={m}
              asked={asked}
              onAsk={i === messages.length - 1 ? ask : undefined}
              noticed={!authenticated && i === messages.length - 1}
            />
          ))
        )}
        {!authenticated && messages.length > 0 && (
          <GuestNotice turns={messages} remaining={remaining} />
        )}
        <div ref={endRef} />
      </div>
    </>
  );
}

/**
 * The five starter cards. A prompt the user must complete (a game or team)
 * is placed in the dock to edit; the rest are sent as they are.
 */
function EmptyState({ onSend }: { onSend: (text: string) => void }) {
  return (
    <div className="flex flex-col gap-2.5">
      {STARTER_PROMPTS.map((p) => {
        const edit = needsInput(p);
        return (
          <button
            key={p.step}
            type="button"
            data-testid="starter-prompt"
            onClick={() => {
              if (edit) {
                window.dispatchEvent(
                  new CustomEvent("mantua:dock-prefill", { detail: promptText(p) }),
                );
              } else {
                onSend(promptText(p));
              }
            }}
            className="flex flex-col gap-1 px-3.5 py-3 bg-bg-elev border border-border-soft rounded-md cursor-pointer text-left hover:border-accent transition-colors"
          >
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-mute">
              Prompt {p.step} · {p.title}
            </span>
            <span className="text-[13px] font-medium leading-snug">{p.headline}</span>
            {edit && (
              <span className="text-[11px] text-text-dim">Fill in the blank, then send.</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
