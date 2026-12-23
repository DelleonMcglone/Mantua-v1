import { useCallback, useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { api, ApiError } from "@/lib/api.ts";
import { eligibilityGate, type EligibilityWire, type GateState } from "./eligibility-core.ts";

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
