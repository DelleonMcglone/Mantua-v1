/**
 * The floating Ask Mantua assistant: what is open, and which of its two
 * conversations is in front. Pure, so the rules are tested without a page.
 *
 * - `analyze` is the research analyst (three questions signed out).
 * - `agent` is the signed-in Sports Agent conversation (trade commands).
 *
 * A conversation that has been opened stays mounted while the panel is
 * minimized, so its messages and the draft in the input are kept.
 */
export type AskView = "analyze" | "agent";

export interface AskState {
  open: boolean;
  maximized: boolean;
  view: AskView;
  /** Conversations opened so far; each stays mounted once it is here. */
  used: readonly AskView[];
}

export const ASK_STORAGE_KEY = "mantua:ask";

export const ASK_CLOSED: AskState = { open: false, maximized: false, view: "analyze", used: [] };

/** Open the panel, on a named conversation or the one last in front. */
export function openAsk(state: AskState, view: AskView = state.view): AskState {
  return {
    ...state,
    open: true,
    view,
    used: state.used.includes(view) ? state.used : [...state.used, view],
  };
}

/** Minimize to the launcher. Nothing is forgotten. */
export function closeAsk(state: AskState): AskState {
  return { ...state, open: false, maximized: false };
}

export function toggleMaximized(state: AskState): AskState {
  return { ...state, maximized: !state.maximized };
}

/**
 * Signing out, or a change of account: the Sports Agent conversation
 * belongs to the account, so it is dropped; the research thread stays.
 */
export function withoutAgent(state: AskState): AskState {
  if (state.view !== "agent" && !state.used.includes("agent")) return state;
  const used = state.used.filter((v) => v !== "agent");
  const view: AskView = "analyze";
  return {
    ...state,
    view,
    used: state.open && !used.includes(view) ? [...used, view] : used,
  };
}

/** What a reload keeps: whether the panel was open, and on what. */
export function serializeAsk(state: AskState): string {
  return JSON.stringify({ open: state.open, view: state.view });
}

export function parseAsk(raw: string | null): AskState {
  if (!raw) return ASK_CLOSED;
  try {
    const parsed = JSON.parse(raw) as { open?: unknown; view?: unknown };
    const view: AskView = parsed.view === "agent" ? "agent" : "analyze";
    const open = parsed.open === true;
    return { open, maximized: false, view, used: open ? [view] : [] };
  } catch {
    return ASK_CLOSED;
  }
}

/** The predefined prompt behind the home page's Start Research. */
export const START_RESEARCH_PROMPT = "Analyze today's games, matchups and markets";
