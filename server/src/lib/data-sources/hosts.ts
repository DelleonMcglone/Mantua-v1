/**
 * Every outside host named in server code, classified. `hosts.test.ts`
 * scans the source for URLs and fails on a host missing from this table,
 * so a new data source cannot be wired in without a decision about where
 * it sits in the registry (Data and Model Ownership Readiness Plan, A1:
 * "every discovered source listed").
 *
 * Kinds:
 *  - `source`: data is read from it; `ids` are its registry entries.
 *  - `infrastructure`: a service Mantua runs on (chain RPC, auth, email,
 *    payments, push, voice, crypto prices for the wallet), not sports or
 *    market data.
 *  - `reference`: a link shown or cited (docs, official pages, CSP
 *    allow-list, SVG namespace); nothing is fetched from it for data.
 *  - `example`: a made-up host in fakes and fixtures.
 *
 * Hosts that appear only in `registry.ts` (candidate URLs) are left out:
 * the registry already lists them.
 */

export type HostClass =
  | { kind: "source"; ids: readonly string[] }
  | { kind: "infrastructure" | "reference" | "example"; note: string };

export const HOSTS: Readonly<Record<string, HostClass>> = {
  // ── data sources ─────────────────────────────────────────────────────
  "site.api.espn.com": { kind: "source", ids: ["espn-site-api"] },
  "site.web.api.espn.com": { kind: "source", ids: ["espn-site-api"] },
  "api.sportradar.com": { kind: "source", ids: ["sportradar-nfl"] },
  "api.the-odds-api.com": { kind: "source", ids: ["the-odds-api"] },
  "api.weather.gov": { kind: "source", ids: ["nws"] },
  "www.weather.gov": { kind: "reference", note: "the weather service's own terms page" },
  "gamma-api.polymarket.com": { kind: "source", ids: ["polymarket-intl"] },
  "clob.polymarket.com": { kind: "source", ids: ["polymarket-intl"] },
  "data-api.polymarket.com": { kind: "source", ids: ["polymarket-intl"] },
  "ws-subscriptions-clob.polymarket.com": { kind: "source", ids: ["polymarket-intl"] },
  "api.elections.kalshi.com": { kind: "source", ids: ["kalshi"] },
  "external-api.kalshi.com": { kind: "source", ids: ["kalshi"] },
  // Release files: nflverse (no gate) and SportsDataverse (history-ingest gate).
  "github.com": {
    kind: "source",
    ids: [
      "nflverse",
      "sdv-hoopr-nba",
      "sdv-hoopr-mbb",
      "sdv-wehoop-wnba",
      "sdv-wehoop-wbb",
      "sdv-fastrhockey",
      "sdv-cfbfastr-espn",
    ],
  },
  "raw.githubusercontent.com": { kind: "source", ids: ["openfootball", "openfootball-other"] },
  "www.retrosheet.org": { kind: "source", ids: ["retrosheet"] },
  "api.x.com": { kind: "source", ids: ["x-api"] },
  "oauth.reddit.com": { kind: "source", ids: ["reddit-api"] },
  "www2.census.gov": { kind: "source", ids: ["us-census-gazetteer"] },
  "api.llama.fi": { kind: "source", ids: ["defillama"] },
  "coins.llama.fi": { kind: "source", ids: ["defillama"] },
  "yields.llama.fi": { kind: "source", ids: ["defillama"] },
  "hermes.pyth.network": { kind: "source", ids: ["pyth-hermes"] },

  // ── infrastructure ───────────────────────────────────────────────────
  "api.github.com": { kind: "infrastructure", note: "release metadata lookup for history-ingest" },
  "www.reddit.com": { kind: "infrastructure", note: "Reddit OAuth token endpoint and post links" },
  "api.circle.com": { kind: "infrastructure", note: "Circle wallets" },
  "console.circle.com": { kind: "reference", note: "console link in messages" },
  "developers.circle.com": { kind: "reference", note: "docs link" },
  "auth.privy.io": { kind: "infrastructure", note: "Privy auth" },
  "api.resend.com": { kind: "infrastructure", note: "email" },
  "api.elevenlabs.io": {
    kind: "infrastructure",
    note: "speech-to-text tokens; user audio goes to ElevenLabs (a privacy point, not a data source)",
  },
  "rpc.mainnet.arc.io": { kind: "infrastructure", note: "Arc RPC" },
  "explorer.arc.io": { kind: "infrastructure", note: "Arc explorer" },
  "base.blockscout.com": { kind: "infrastructure", note: "chain explorer API" },
  "api.web3modal.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "explorer-api.walletconnect.com": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "pulse.walletconnect.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "relay.walletconnect.com": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "relay.walletconnect.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "rpc.walletconnect.com": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "rpc.walletconnect.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "secure.walletconnect.com": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "secure.walletconnect.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "verify.walletconnect.com": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "verify.walletconnect.org": { kind: "infrastructure", note: "WalletConnect (CSP)" },
  "www.walletlink.org": { kind: "infrastructure", note: "Coinbase wallet (CSP)" },
  "js.stripe.com": { kind: "infrastructure", note: "Stripe (CSP)" },
  "crypto-js.stripe.com": { kind: "infrastructure", note: "Stripe (CSP)" },
  "challenges.cloudflare.com": { kind: "infrastructure", note: "Turnstile (CSP)" },
  "fonts.googleapis.com": { kind: "infrastructure", note: "fonts (CSP)" },
  "fonts.gstatic.com": { kind: "infrastructure", note: "fonts (CSP)" },
  "www.youtube-nocookie.com": { kind: "infrastructure", note: "embedded video (CSP)" },
  "mantua.ai": { kind: "infrastructure", note: "Mantua's own site" },
  "www.mantua.ai": { kind: "infrastructure", note: "Mantua's own site" },
  "test-mantua.vercel.app": { kind: "infrastructure", note: "Mantua's own deployment" },

  // ── references ───────────────────────────────────────────────────────
  "developer.sportradar.com": { kind: "reference", note: "API docs cited in comments" },
  "the-odds-api.com": { kind: "reference", note: "published terms cited in the rights registry" },
  "assets.kalshi.com": {
    kind: "reference",
    note: "developer agreement cited in the rights registry",
  },
  "www.espn.com": { kind: "reference", note: "article links" },
  "polymarket.com": { kind: "reference", note: "market page links" },
  "kalshi.com": { kind: "reference", note: "market page links" },
  "x.com": { kind: "reference", note: "post links" },
  "www.mlssoccer.com": { kind: "reference", note: "official schedule announcement cited" },
  "www.ligamx.net": { kind: "reference", note: "official schedule announcement cited" },
  "www.w3.org": { kind: "reference", note: "SVG namespace" },

  // ── examples ─────────────────────────────────────────────────────────
  "mantua-verify.example": { kind: "example", note: "fake host" },
};

/** Hosts named in a URL literal: http, https or wss. */
export function hostsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(?:https?|wss):\/\/([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g)) {
    const host = m[1];
    if (host) out.add(host.toLowerCase());
  }
  return [...out];
}
