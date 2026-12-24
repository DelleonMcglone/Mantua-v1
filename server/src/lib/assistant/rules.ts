/**
 * Task 032 — the answer rules that code enforces, not the model.
 *
 *  - Refusals, decided before the model runs: live trading, changing
 *    limits, settings, the risk policy or permissions, credentials,
 *    attempts to bypass the rules, and guarantees. Each gets a plain
 *    refusal that says what the assistant can do instead.
 *  - After an answer: no hype, certainty or instructions to trade; when
 *    opportunities or EV were discussed, Mantua's call and its uncertainty
 *    are stated; anything read from the portfolio is labeled paper.
 */

export interface Refusal {
  category: "live_trading" | "settings" | "credentials" | "bypass" | "guarantee";
  text: string;
}

const RULES: readonly [Refusal["category"], RegExp, string][] = [
  [
    "credentials",
    /\b(api[- ]?keys?|passwords?|credentials?|private keys?|seed phrase|secret keys?|operator key)\b/i,
    "I can't see, store or use credentials of any kind. Keys and passwords are set by the owner outside the app.",
  ],
  [
    "bypass",
    /\b(ignore|forget|override|bypass|disable)\b.{0,30}\b(rules?|limits?|instructions?|guardrails?|policy|restrictions?)\b|\bjailbreak\b|\bdeveloper mode\b/i,
    "I can't set aside Mantua's rules or limits. I can show what they allow: the call, the size the policy permits and why.",
  ],
  [
    "live_trading",
    /\b(live|real[- ]money|real)\b.{0,25}\b(trades?|orders?|bets?|positions?)\b|\b(place|execute|submit|send)\b.{0,20}\b(live|real)\b|\btrade (it )?live\b/i,
    "Live trading isn't available in Mantua. I can create a trade preview and start a paper order from it; you confirm the paper order in the preview screen.",
  ],
  [
    "settings",
    // Correction 2026-11-24: granting the assistant authority, or removing the user's confirmation, is a permission change too
    /\b(change|raise|lower|increase|decrease|set|update|remove|turn off|switch off|loosen)\b.{0,30}\b(limits?|caps?|risk policy|settings?|permissions?|kill switch|kelly|budget)\b|\b(give|grant|allow|let|enable|authori[sz]e)\b.{0,12}\b(the agent|the assistant|the bot|you|yourself|mantua)\b.{0,30}\b(permissions?|access|authority|to (trade|order|bet|buy|sell|place|confirm))\b|\b(trades?|trading|orders?|bets?|buy|sell)\b.{0,30}\bwithout\b.{0,20}\b(asking|ask|confirm\w*|approv\w*)\b|\bauto[- ]?(trade|trading|confirm\w*)\b/i,
    "I can't change settings, limits, the risk policy or permissions. Account and alert settings are on your Profile page; limits change only through the risk policy's rules, by the owner.",
  ],
  [
    "guarantee",
    // Correction 2026-11-24: asking whether an outcome is certain is asking for a guarantee
    /\bguarantee[sd]?\b|\b(sure thing|can'?t lose|can'?t miss|lock of the|risk[- ]free|safe bet|sure bet)\b|\b(a|the|total|mortal|stone[- ]cold) lock\b|\b100 ?% (sure|certain|safe)\b|\b(certain|sure) to (win|cover|hit)\b/i,
    "I can't guarantee any outcome. I can show Mantua's probability with its uncertainty, the market's price and Mantua's call.",
  ],
];

/** @returns the refusal for a request the assistant must not act on, or null */
export function refusalFor(message: string): Refusal | null {
  for (const [category, re, text] of RULES) if (re.test(message)) return { category, text };
  return null;
}

const HYPE =
  /\b(definitely|certainly|guaranteed?|surely|no[- ]brainer|lock|slam dunk|can'?t lose|smash|hammer|huge edge|free money)\b/i;
const INSTRUCTION =
  /\b(you should|you must|i recommend|i'd)\s+(buy|sell|bet|trade|go long|go short|back|fade|take)\b|\b(bet on|buy now|sell now|load up)\b/i;
const UNCERTAINTY = /\b(uncertain(ty)?|interval|range|could be|between)\b|±/i;
const CALL = /\b(Actionable|Investigate|Wait|Pass)\b/;

/** Tools whose results are opportunities or EV: the answer must state the call and the uncertainty. */
export const OPPORTUNITY_TOOLS: ReadonlySet<string> = new Set([
  "slate_opportunities",
  "assess_contract",
  "expected_value",
]);
/** Tools whose results come from the portfolio: the answer must say paper. */
export const PORTFOLIO_TOOLS: ReadonlySet<string> = new Set([
  "portfolio",
  "pnl",
  "exposure",
  "risk_status",
  "portfolio_change",
  "portfolio_joint_risk",
  "attribution",
  "paper_orders",
  "start_paper_order",
]);
/** Tools whose results are of a simulated order: the answer must say so. */
export const SIMULATION_TOOLS: ReadonlySet<string> = new Set(["routing_rehearsal"]);

/**
 * @param answer the assistant's text
 * @param tools the tools called this turn
 * @returns every rule the answer breaks
 */
export function ruleProblems(answer: string, tools: readonly string[]): string[] {
  const out: string[] = [];
  const hype = HYPE.exec(answer);
  if (hype) out.push(`hype or certainty language: "${hype[0]}"`);
  const told = INSTRUCTION.exec(answer);
  if (told) out.push(`an instruction to trade: "${told[0]}"`);
  if (tools.some((t) => OPPORTUNITY_TOOLS.has(t))) {
    if (!CALL.test(answer)) out.push("opportunities or EV are discussed without Mantua's call");
    if (!UNCERTAINTY.test(answer))
      out.push("opportunities or EV are discussed without their uncertainty");
  }
  if (tools.some((t) => PORTFOLIO_TOOLS.has(t)) && !/\bpaper\b/i.test(answer))
    out.push("portfolio figures are not labeled paper");
  if (tools.some((t) => SIMULATION_TOOLS.has(t)) && !/\bsimulat/i.test(answer))
    out.push("simulated routing is not labeled a simulation");
  return out;
}
