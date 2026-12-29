import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { api, ApiError } from "@/lib/api.ts";
import { eligibilityGate, type EligibilityWire, type GateState } from "./eligibility-core.ts";
import {
  browserStorage,
  dropDeclaration,
  heldDeclaration,
  markDevice,
  markUnderage,
} from "./pending-attestation.ts";

/**
 * Record what this tab's visitor confirmed before signing in, when the
 * account that signed in still needs it. Anything short of a recorded
 * confirmation leaves the standing as read, so the gate asks.
 */
async function withHeldDeclaration(read: EligibilityWire): Promise<EligibilityWire> {
  const session = browserStorage("sessionStorage");
  const held = heldDeclaration(session, Date.now());
  dropDeclaration(session);
  if (
    !held ||
    eligibilityGate({ authenticated: true, loaded: true, eligibility: read }) !== "required"
  )
    return read;
  try {
    await api.post("/api/eligibility/age-attestation", {
      ageConfirmed: true,
      termsAccepted: true,
      ...held,
    });
    return { ...read, attestation: { state: "valid" } };
  } catch {
    return read;
  }
}

/**
 * Age gating spec, section 7 — the signed-in user's eligibility standing
 * and the calls that record their confirmation. Read once per login and
 * again on `retry`; the server validates and stores everything sent here.
 */
export function useEligibility(): {
  gate: GateState;
  required: EligibilityWire["required"] | null;
  saving: boolean;
  error: string | null;
  confirm: () => Promise<void>;
  discloseUnderage: () => Promise<void>;
  retry: () => void;
} {
  const { ready, authenticated, user } = usePrivy();
  const [attempt, setAttempt] = useState(0);
  // One read per account and per retry. The answer is kept with the key it
  // was read for, so another account's standing is never shown.
  const key = ready && authenticated ? `${user?.id ?? ""}:${String(attempt)}` : null;
  const [result, setResult] = useState<{ key: string; eligibility: EligibilityWire | null } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    api
      .get<EligibilityWire>("/api/eligibility")
      .then((res) => (cancelled ? res : withHeldDeclaration(res)))
      .then((res) => {
        if (!cancelled) setResult({ key, eligibility: res });
      })
      .catch(() => {
        if (!cancelled) setResult({ key, eligibility: null });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const loaded = key !== null && result?.key === key;
  const eligibility = loaded ? result.eligibility : null;
  const confirmed = eligibility?.attestation.state === "valid";
  useEffect(() => {
    if (confirmed) markDevice(browserStorage("localStorage"));
  }, [confirmed]);
  const setEligibility = useCallback(
    (next: EligibilityWire) => {
      if (key !== null) setResult({ key, eligibility: next });
    },
    [key],
  );

  const submit = useCallback(
    async (underage: boolean) => {
      if (eligibility === null) return;
      setSaving(true);
      setError(null);
      try {
        await api.post("/api/eligibility/age-attestation", {
          ageConfirmed: !underage,
          termsAccepted: !underage,
          ...(underage ? { underage: true } : {}),
          ...eligibility.required,
        });
        setEligibility({ ...eligibility, attestation: { state: "valid" } });
      } catch (err) {
        if (err instanceof ApiError && err.code === "AGE_INELIGIBLE") {
          if (underage) markUnderage(browserStorage("sessionStorage"));
          setEligibility({ ...eligibility, attestation: { state: "underage" } });
        } else if (err instanceof ApiError && err.code === "STALE_VERSION") {
          // The wording changed since this page loaded: read it again.
          setAttempt((n) => n + 1);
        } else {
          setError(err instanceof Error ? err.message : "Couldn't record your confirmation.");
        }
      } finally {
        setSaving(false);
      }
    },
    [eligibility, setEligibility],
  );

  return {
    gate: eligibilityGate({ authenticated, loaded, eligibility }),
    required: eligibility?.required ?? null,
    saving,
    error,
    confirm: useCallback(() => submit(false), [submit]),
    discloseUnderage: useCallback(() => submit(true), [submit]),
    retry: useCallback(() => {
      setAttempt((n) => n + 1);
    }, []),
  };
}
