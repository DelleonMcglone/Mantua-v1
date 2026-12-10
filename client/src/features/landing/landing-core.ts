/** The pure half of the private-beta front door (owner, 2026-11-26): what
 *  the server answers about the access code, and which routes the gate
 *  holds. No React here so it runs under node:test.
 *
 *  The code itself is checked only on the server (`/api/beta-access`), so
 *  it is not in this bundle. A soft gate, not security. */

/** Where this browser stands: asking the server, let in, or not. */
export type BetaAccess = "checking" | "granted" | "denied";

/** The access-code form's states. */
export type AccessFormState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "error"; message: string };

/** Remembers a correct entry so a returning visitor's first paint is the
 *  app, not a flash of the landing page. The httpOnly cookie is the record;
 *  this is only a hint, re-checked against the server on every load. */
export const ACCESS_HINT_KEY = "mantua:beta-access";

/** Turn the server's reply to a submitted code into the form's next
 *  state, or `granted`. */
export function readAccessReply(
  status: number,
  body: { ok?: boolean; error?: string } | null,
): { kind: "granted" } | { kind: "error"; message: string } {
  if (status === 200 && body?.ok) return { kind: "granted" };
  if (status === 401) return { kind: "error", message: body?.error ?? "That code didn't work." };
  if (status === 400) return { kind: "error", message: "Enter your access code." };
  if (status === 429) return { kind: "error", message: "Too many tries — wait a few minutes." };
  return { kind: "error", message: "Could not check the code. Try again." };
}

/** The server's answer to "does this browser hold access?". `null` when
 *  it could not say (network, outage): the caller keeps what it had. */
export function readAccessStatus(
  status: number,
  body: { granted?: unknown } | null,
): "granted" | "denied" | null {
  if (status !== 200 || typeof body?.granted !== "boolean") return null;
  return body.granted ? "granted" : "denied";
}

/** Route kinds the gate never holds: the public legal and docs pages
 *  (the landing page's footer links to them). The operator pages, an
 *  agent's public page and the calibration record are answered before
 *  the gate in App.tsx, so they are not listed here. */
const GATE_EXEMPT: ReadonlySet<string> = new Set(["legal", "docs"]);

/**
 * What a visitor gets for a route: the app, the landing page, or a
 * loading screen while the server is asked. A Privy session already on
 * this browser counts as access, so existing users are not locked out.
 */
/** Session flag (PR #159, owner 2026-12-01): this browser was signed in
 *  during this session, so signing out lands on the home page with its
 *  own Log in rather than back at the access-code landing page. Session
 *  storage: a fresh visit still meets the gate. */
export const BEEN_IN_KEY = "mantua:been-in";

export function readBeenIn(): boolean {
  try {
    return sessionStorage.getItem(BEEN_IN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markBeenIn(): void {
  try {
    sessionStorage.setItem(BEEN_IN_KEY, "1");
  } catch {
    // Storage unavailable: signing out shows the landing page, no worse.
  }
}

export function betaGate(input: {
  access: BetaAccess;
  authenticated: boolean;
  routeKind: string;
  /** This browser signed in earlier in the session (see `markBeenIn`). */
  beenIn?: boolean;
}): "app" | "landing" | "checking" {
  if (
    input.authenticated ||
    input.access === "granted" ||
    input.beenIn === true ||
    GATE_EXEMPT.has(input.routeKind)
  ) {
    return "app";
  }
  return input.access === "checking" ? "checking" : "landing";
}

/** The old landing page's URL. Old links still work: they open the app,
 *  which shows the landing page until the code is entered. */
export const WAITLIST_PATH = "/waitlist";

export function isWaitlistPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === WAITLIST_PATH;
}

/** `/login` opens the app with the login modal up (after the code, if
 *  this browser has not entered it yet), then settles on `/`. */
export const LOGIN_PATH = "/login";

export function isLoginPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === LOGIN_PATH;
}
