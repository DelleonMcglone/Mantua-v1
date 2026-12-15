/**
 * Homepage and agent UX spec, P2 — which anonymous usage events the app
 * sends and when. Pure: the sender, the clock and the tab's storage are
 * passed in. An event is a name from the server's fixed list, phone or
 * desktop, and for the first opening the time since the page loaded.
 * Never a message's text, a wallet, an account or a session id.
 */
export type UsageName =
  | "ask_first_open"
  | "ask_open_launcher"
  | "ask_open_research_cta"
  | "ask_open_agent_card"
  | "ask_context_used"
  | "ask_return"
  | "ask_message_research"
  | "ask_message_agent"
  | "agent_create"
  | "agent_manage"
  | "trade_submitted"
  | "trade_after_research";

/** How the assistant was opened; "other" (a typed link, a command) has no event of its own. */
export type OpenSource = "launcher" | "research_cta" | "agent_card" | "other";

export interface UsageDeps {
  send: (name: UsageName, elapsedMs?: number) => void;
  /** Milliseconds since the page loaded. */
  sinceLoad: () => number;
  /** The tab's storage (sessionStorage), or null where there is none. */
  storage: Pick<Storage, "getItem" | "setItem"> | null;
}

const MESSAGED = "mantua:usage-messaged";
const RESEARCHED = "mantua:usage-researched";

const OPEN_EVENT: Partial<Record<OpenSource, UsageName>> = {
  launcher: "ask_open_launcher",
  research_cta: "ask_open_research_cta",
  agent_card: "ask_open_agent_card",
};

export function createUsage(deps: UsageDeps) {
  let openedThisLoad = false;
  const flag = (key: string): boolean => {
    try {
      return deps.storage?.getItem(key) === "1";
    } catch {
      return false;
    }
  };
  const raise = (key: string) => {
    try {
      deps.storage?.setItem(key, "1");
    } catch {
      // No storage: the events that depend on the flag are simply not sent.
    }
  };
  return {
    /** The assistant went from closed to open. */
    opened(source: OpenSource) {
      if (!openedThisLoad) {
        openedThisLoad = true;
        deps.send("ask_first_open", deps.sinceLoad());
      }
      const named = OPEN_EVENT[source];
      if (named) deps.send(named);
      if (flag(MESSAGED)) deps.send("ask_return");
    },
    /** A message was sent to a conversation: counted, never read. */
    message(view: "analyze" | "agent") {
      deps.send(view === "agent" ? "ask_message_agent" : "ask_message_research");
      raise(MESSAGED);
      if (view === "analyze") raise(RESEARCHED);
    },
    contextUsed() {
      deps.send("ask_context_used");
    },
    agentCreate() {
      deps.send("agent_create");
    },
    agentManage() {
      deps.send("agent_manage");
    },
    tradeSubmitted() {
      deps.send("trade_submitted");
      if (flag(RESEARCHED)) deps.send("trade_after_research");
    },
  };
}

export type Usage = ReturnType<typeof createUsage>;
