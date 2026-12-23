/**
 * Geolocation verification (age gating spec, section 4), phase 4: the
 * interface a geolocation compliance provider plugs into, and the default
 * that stands until one is chosen, contracted and validated.
 *
 * No provider is selected. `ACTIVE_LOCATION_PROVIDER` is `denyAllProvider`,
 * which never verifies anyone, so the eligibility service still denies live
 * trading for every user (`LOCATION_UNAVAILABLE`). Putting a real provider
 * in that one constant is the change that could open live trading, and it
 * is the founder's and counsel's decision, not a code default.
 *
 * What a provider reports is not trusted as it stands. `toEvidence` turns a
 * report into the evidence the decision reads, and fails closed: a report
 * that is refused, late, for another user or session, too coarse, already
 * expired or flagged for any fraud signal yields no usable evidence. A
 * server, agent wallet or relayer location is never a stand-in for the
 * user's: the only location here is the one the provider measured for
 * this user in this session.
 *
 * Nothing in this file stores or logs a coordinate. A provider returns a
 * jurisdiction and its own reference for the check, and that is all that
 * is kept.
 */
import type { LocationEvidence } from "./decide.ts";

/** What the server asks a provider to verify. */
export interface LocationRequest {
  userId: string;
  sessionId: string | null;
  /** The opaque payload the provider's own client SDK collected on the
   *  user's device (device location, integrity signals). Never parsed or
   *  trusted here; it is only handed to the provider. Null until the client
   *  integration exists, which a real provider must treat as a refusal. */
  clientPayload: string | null;
}

/** The fraud and quality signals section 4 names. True means detected. */
export interface LocationSignals {
  vpn: boolean;
  proxy: boolean;
  tor: boolean;
  remoteDesktop: boolean;
  emulator: boolean;
  spoofed: boolean;
  /** The payload or the provider's own attestation failed its integrity check. */
  tampered: boolean;
  /** Device, network and other signals disagree about where the user is. */
  conflicting: boolean;
  /** Too close to a border to place the user in one jurisdiction. */
  borderAmbiguous: boolean;
}

export const LOCATION_SIGNALS = [
  "vpn",
  "proxy",
  "tor",
  "remoteDesktop",
  "emulator",
  "spoofed",
  "tampered",
  "conflicting",
  "borderAmbiguous",
] as const satisfies readonly (keyof LocationSignals)[];

export const LOCATION_FAILURES = [
  "NO_PROVIDER",
  "PERMISSION_DENIED",
  "LOCATION_UNDETERMINED",
  "PROVIDER_UNAVAILABLE",
  "INVALID_PAYLOAD",
] as const;
export type LocationFailure = (typeof LOCATION_FAILURES)[number];

export type ProviderReport =
  | { ok: false; reason: LocationFailure }
  | {
      ok: true;
      /** The provider's reference for this check. */
      ref: string;
      /** The user and session the provider says it verified. */
      userId: string;
      sessionId: string | null;
      /** "US-CA" style for a US jurisdiction; anything else is unsupported. */
      jurisdiction: string;
      verifiedAt: Date;
      /** When the provider's own attestation lapses. */
      expiresAt: Date;
      accuracyMeters: number;
      signals: LocationSignals;
    };

export interface LocationProvider {
  /** Recorded with decisions' references; "none" for the default. */
  name: string;
  verify: (request: LocationRequest) => Promise<ProviderReport>;
}

/** The default: no provider is integrated, so nobody is ever verified. */
export const denyAllProvider: LocationProvider = {
  name: "none",
  verify: () => Promise.resolve({ ok: false, reason: "NO_PROVIDER" }),
};

/**
 * The provider in force. Changing this is a release decision (spec section
 * 11): it needs a contracted provider, counsel's validation of it, and the
 * founder's approval.
 */
export const ACTIVE_LOCATION_PROVIDER: LocationProvider = denyAllProvider;

export interface LocationSettings {
  /** The longest a verification is honoured, whatever the provider says. */
  maxLifetimeMs: number;
  /** A verification older than this when it arrives is not used. */
  maxAgeMs: number;
  /** A fix coarser than this cannot place a user in a jurisdiction. */
  maxAccuracyMeters: number;
  /** How long to wait for the provider before treating it as down. */
  timeoutMs: number;
}

/**
 * Conservative placeholders. The spec leaves the lifetime to "provider
 * capabilities and legal requirements"; these stand until counsel and the
 * chosen provider set them, and they only ever shorten what a provider
 * grants.
 */
export const LOCATION_SETTINGS: LocationSettings = {
  maxLifetimeMs: 60_000,
  maxAgeMs: 30_000,
  maxAccuracyMeters: 500,
  timeoutMs: 5_000,
};

/** A clock that runs ahead of ours by more than this is not believed. */
const CLOCK_SKEW_MS = 5_000;

/**
 * Turn a provider's report into the evidence the decision reads, or null
 * when there is nothing usable. Null is the answer for: a refusal; a report
 * for another user or session; one dated in the future or too old; one with
 * no reference or jurisdiction. A report that is usable but flagged, too
 * coarse or otherwise doubtful becomes evidence marked untrusted, so the
 * decision records the provider's reference alongside the denial.
 */
export function toEvidence(
  report: ProviderReport,
  request: LocationRequest,
  now: Date,
  settings: LocationSettings = LOCATION_SETTINGS,
): LocationEvidence | null {
  if (!report.ok) return null;
  if (report.ref.trim() === "" || report.jurisdiction.trim() === "") return null;
  // Bound to this user and this session: no reuse across accounts or devices.
  if (report.userId !== request.userId) return null;
  if (request.sessionId === null || report.sessionId !== request.sessionId) return null;

  const verifiedAt = report.verifiedAt.getTime();
  const expiresAt = report.expiresAt.getTime();
  const t = now.getTime();
  if (!Number.isFinite(verifiedAt) || !Number.isFinite(expiresAt)) return null;
  if (verifiedAt > t + CLOCK_SKEW_MS) return null;
  if (t - verifiedAt > settings.maxAgeMs) return null;

  // Each named signal must be a plain false: one that is missing, null or
  // anything else is read as detected.
  const signals: Partial<Record<keyof LocationSignals, unknown>> = report.signals;
  const flagged = LOCATION_SIGNALS.some((name) => signals[name] !== false);
  const coarse =
    !Number.isFinite(report.accuracyMeters) ||
    report.accuracyMeters < 0 ||
    report.accuracyMeters > settings.maxAccuracyMeters;

  return {
    ref: report.ref,
    userId: report.userId,
    sessionId: report.sessionId,
    jurisdiction: report.jurisdiction,
    // Never longer than the provider grants, never longer than our own cap.
    expiresAt: new Date(Math.min(expiresAt, verifiedAt + settings.maxLifetimeMs)),
    trusted: !flagged && !coarse,
  };
}

/** The provider's answer, or "unavailable" if it throws or takes too long. */
async function ask(
  provider: LocationProvider,
  request: LocationRequest,
  timeoutMs: number,
): Promise<ProviderReport> {
  const down: ProviderReport = { ok: false, reason: "PROVIDER_UNAVAILABLE" };
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<ProviderReport>((resolve) => {
    timer = setTimeout(() => {
      resolve(down);
    }, timeoutMs);
  });
  try {
    return await Promise.race([provider.verify(request), late]);
  } catch {
    return down;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The eligibility service's location source over a provider. A provider
 * that throws, hangs or answers with something unusable is a provider with
 * no answer: the source returns null and the decision denies. So is a
 * request with no session: evidence is bound to a session, and the trading
 * paths must supply one before any provider can pass (phase 5).
 * `onFailure` reports why, for the outage and bypass alerts of section 8;
 * it is told the reason only, never a location.
 */
export function locationSource(
  provider: LocationProvider = ACTIVE_LOCATION_PROVIDER,
  options: {
    settings?: LocationSettings;
    now?: () => Date;
    clientPayload?: (userId: string, sessionId: string | null) => string | null;
    onFailure?: (reason: LocationFailure | "REJECTED_REPORT", provider: string) => void;
  } = {},
): (userId: string, sessionId: string | null) => Promise<LocationEvidence | null> {
  const settings = options.settings ?? LOCATION_SETTINGS;
  return async (userId, sessionId) => {
    const request: LocationRequest = {
      userId,
      sessionId,
      clientPayload: options.clientPayload?.(userId, sessionId) ?? null,
    };
    const report = await ask(provider, request, settings.timeoutMs);
    if (!report.ok) {
      options.onFailure?.(report.reason, provider.name);
      return null;
    }
    const evidence = toEvidence(report, request, options.now?.() ?? new Date(), settings);
    if (evidence === null) options.onFailure?.("REJECTED_REPORT", provider.name);
    return evidence;
  };
}
