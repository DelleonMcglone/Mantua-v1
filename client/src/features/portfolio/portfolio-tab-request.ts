/**
 * Beta session 2026-12-06 — the paper portfolio has its own tab in the
 * portfolio card. A link elsewhere ("View paper portfolio" on the paper
 * ticket) asks for that tab here: the request is kept until the card
 * mounts, and a card already on screen hears the event.
 */
export type PortfolioTab = "assets" | "positions" | "agent" | "paper" | "activity";

const EVENT = "mantua:portfolio-tab";
let pending: PortfolioTab | null = null;

/** Ask the portfolio card to show a tab, now or when it next mounts. */
export function requestPortfolioTab(tab: PortfolioTab): void {
  pending = tab;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

/** The requested tab, without clearing it (the phone profile reads it first). */
export function peekPortfolioTab(): PortfolioTab | null {
  return pending;
}

/** The requested tab, cleared: the card that shows it takes it. */
export function takePortfolioTab(): PortfolioTab | null {
  const tab = pending;
  pending = null;
  return tab;
}

/** Hear requests made while the card is on screen. Returns the unsubscribe. */
export function onPortfolioTabRequest(handler: (tab: PortfolioTab) => void): () => void {
  const listener = () => {
    const tab = takePortfolioTab();
    if (tab) handler(tab);
  };
  window.addEventListener(EVENT, listener);
  return () => {
    window.removeEventListener(EVENT, listener);
  };
}
