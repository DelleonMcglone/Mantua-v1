/**
 * Task 067 (G-006 follow-up) — the Content-Security-Policy the SPA ships.
 * Every third-party origin the client loads is listed once, with the
 * reason, and `buildCsp()` renders the header value that `vercel.json`
 * carries (a test keeps the two identical). Violations post to
 * `/api/csp-report` (see routes/csp-report.ts).
 *
 * SEC-014 — ENFORCED since 2026-12-15 (it was report-only). Adding a
 * third-party script, frame or connection now needs an entry here, or the
 * browser blocks it. The browser suite runs against the production build
 * with this exact header (client/playwright.csp.config.ts) and fails on
 * any violation.
 *
 * Host lists follow the vendor CSP guidance for the pinned SDK versions
 * (Privy react-auth 3.x, WalletConnect/Reown via Privy, Plaid Link, Google
 * Fonts) plus the Arc RPC host in client/src/lib/chains.ts.
 */
export interface CspSource {
  origin: string;
  why: string;
}

export const CSP_REPORT_PATH = "/api/csp-report";

export const CSP_SOURCES: Record<"script" | "frame" | "connect" | "style" | "font", CspSource[]> = {
  script: [
    { origin: "https://challenges.cloudflare.com", why: "Privy's Turnstile challenge" },
    // SEC-014 — seen in production reports 2026-12-15: Privy 3.53 loads
    // Stripe's crypto onramp (@stripe/crypto) on every page.
    { origin: "https://js.stripe.com", why: "Stripe.js, loaded by Privy's onramp" },
    { origin: "https://crypto-js.stripe.com", why: "Stripe crypto onramp, loaded by Privy" },
  ],
  frame: [
    { origin: "https://auth.privy.io", why: "Privy embedded-wallet iframe" },
    { origin: "https://challenges.cloudflare.com", why: "Privy's Turnstile challenge" },
    { origin: "https://verify.walletconnect.com", why: "WalletConnect verify frame" },
    { origin: "https://verify.walletconnect.org", why: "WalletConnect verify frame" },
    { origin: "https://secure.walletconnect.com", why: "WalletConnect secure frame" },
    { origin: "https://secure.walletconnect.org", why: "WalletConnect secure frame" },
    { origin: "https://www.youtube-nocookie.com", why: "the landing page's demo video" },
    { origin: "https://js.stripe.com", why: "Stripe.js frame, loaded by Privy's onramp" },
  ],
  connect: [
    { origin: "https://auth.privy.io", why: "Privy auth API" },
    { origin: "https://*.rpc.privy.systems", why: "Privy wallet RPC" },
    { origin: "wss://relay.walletconnect.com", why: "WalletConnect relay" },
    { origin: "wss://relay.walletconnect.org", why: "WalletConnect relay" },
    { origin: "wss://www.walletlink.org", why: "Coinbase Wallet link" },
    { origin: "https://explorer-api.walletconnect.com", why: "WalletConnect explorer" },
    { origin: "https://api.web3modal.org", why: "WalletConnect modal assets" },
    { origin: "https://pulse.walletconnect.org", why: "WalletConnect telemetry" },
    { origin: "https://rpc.mainnet.arc.io", why: "Arc RPC (public fallback)" },
    { origin: "https://rpc.walletconnect.org", why: "WalletConnect session chain RPC" },
    { origin: "https://rpc.walletconnect.com", why: "WalletConnect session chain RPC" },
    {
      origin: "wss://api.elevenlabs.io",
      why: "Scribe v2 Realtime transcription socket (task 069, V-001)",
    },
  ],
  style: [{ origin: "https://fonts.googleapis.com", why: "Inter / JetBrains Mono stylesheet" }],
  font: [{ origin: "https://fonts.gstatic.com", why: "Google Fonts files" }],
};

const origins = (key: keyof typeof CSP_SOURCES): string =>
  CSP_SOURCES[key].map((s) => s.origin).join(" ");

/**
 * The policy, one directive per entry. `img-src` allows any https origin
 * because team logos come from whichever data provider served the game.
 * `style-src` needs `'unsafe-inline'` for React inline styles and the
 * Tailwind runtime. `frame-ancestors 'none'` matches `X-Frame-Options:
 * DENY` (SEC-014: it only takes effect in an enforced policy).
 */
export function cspDirectives(): string[] {
  return [
    "default-src 'self'",
    `script-src 'self' ${origins("script")}`,
    `style-src 'self' 'unsafe-inline' ${origins("style")}`,
    `font-src 'self' data: ${origins("font")}`,
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${origins("connect")}`,
    `frame-src 'self' ${origins("frame")}`,
    `child-src 'self' ${origins("frame")}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
  ];
}

/** The enforced `Content-Security-Policy` header value. */
export function buildCsp(): string {
  return cspDirectives().join("; ");
}
