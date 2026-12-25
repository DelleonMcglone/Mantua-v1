/**
 * The declaration a visitor makes before signing in, kept for this tab
 * until there is an account to record it against (D-201). Signing in can
 * reload the page, so it lives in session storage. It proves nothing by
 * itself: once signed in it is sent to the server, which checks and stores
 * it, and a block already on the account stands. Pure apart from the
 * storage it is handed.
 */
import { TERMS_VERSION } from "../../lib/legal-version.ts";
import {
  AGE_ATTESTATION_VERSION,
  PRIVACY_VERSION,
  type EligibilityWire,
} from "./eligibility-core.ts";

const PENDING_KEY = "mantua:pending-attestation";
const UNDERAGE_KEY = "mantua:underage";
const DEVICE_KEY = "mantua:attested";
/** Long enough to sign in; short enough not to speak for the next person. */
const PENDING_TTL_MS = 60 * 60 * 1000;

type Declaration = EligibilityWire["required"];
export type AttestationStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** What a visitor confirms before signing in: the wording and versions this page shows. */
export const CURRENT_DECLARATION: Declaration = {
  ageThreshold: 18,
  attestationVersion: AGE_ATTESTATION_VERSION,
  termsVersion: TERMS_VERSION,
  privacyVersion: PRIVACY_VERSION,
};

export function keepDeclaration(session: AttestationStorage, now: number): void {
  try {
    session.setItem(PENDING_KEY, JSON.stringify({ at: now, ...CURRENT_DECLARATION }));
  } catch {
    // No storage: the signed-in gate asks instead.
  }
}

/** @returns the declaration made in this tab within the hour, or null */
export function heldDeclaration(session: AttestationStorage, now: number): Declaration | null {
  try {
    const raw = session.getItem(PENDING_KEY);
    if (!raw) return null;
    const held = JSON.parse(raw) as ({ at?: unknown } & Partial<Declaration>) | null;
    const fresh = typeof held?.at === "number" && now >= held.at && now - held.at < PENDING_TTL_MS;
    // A page updated since then may show other Terms: those were not accepted.
    const same = (Object.keys(CURRENT_DECLARATION) as (keyof Declaration)[]).every(
      (k) => held?.[k] === CURRENT_DECLARATION[k],
    );
    return fresh && same ? CURRENT_DECLARATION : null;
  } catch {
    return null;
  }
}

export function dropDeclaration(session: AttestationStorage): void {
  try {
    session.removeItem(PENDING_KEY);
  } catch {
    // No storage, nothing kept.
  }
}

/** The visitor said they are under age: this tab offers no sign-in. */
export function markUnderage(session: AttestationStorage): void {
  dropDeclaration(session);
  try {
    session.setItem(UNDERAGE_KEY, "1");
  } catch {
    // No storage: the disclosure lasts as long as the open dialog.
  }
}

/** An account with a current confirmation has used this browser: do not ask before signing in. */
export function markDevice(local: AttestationStorage): void {
  try {
    local.setItem(DEVICE_KEY, AGE_ATTESTATION_VERSION);
  } catch {
    // No storage: a returning user can still say they have an account.
  }
}

/** What signing in opens with: the age step, the login, or the refusal. */
export type SignInStep = "age" | "login" | "blocked";

export function firstSignInStep(
  session: AttestationStorage,
  local: AttestationStorage,
  now: number,
): SignInStep {
  try {
    if (session.getItem(UNDERAGE_KEY) === "1") return "blocked";
    if (local.getItem(DEVICE_KEY) === AGE_ATTESTATION_VERSION) return "login";
  } catch {
    return "age";
  }
  return heldDeclaration(session, now) ? "login" : "age";
}

const NOTHING: AttestationStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

/** This browser's storage; reading the property itself can throw in private modes. */
export function browserStorage(kind: "sessionStorage" | "localStorage"): AttestationStorage {
  try {
    return window[kind];
  } catch {
    return NOTHING;
  }
}
