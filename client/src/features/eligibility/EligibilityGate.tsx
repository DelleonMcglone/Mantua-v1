import { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button.tsx";
import {
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { CONTACT_EMAIL } from "@/lib/contact.ts";
import {
  AGE_FAILURE,
  ageStatement,
  canContinue,
  TERMS_STATEMENT,
  type GateState,
} from "./eligibility-core.ts";

/**
 * Age gating spec, section 7 — the onboarding gate a signed-in user meets
 * before the app: two separate confirmations, both unticked to begin with,
 * and Continue held until both are ticked. It cannot be dismissed; the
 * ways out are to confirm or to sign out. The Terms and the Privacy Policy
 * open from it, and the gate is waiting on the way back.
 *
 * It asks for no date of birth, name or document.
 *
 * A visitor who has not signed in meets the same dialog first (`visitor`,
 * from `SignInFlow.tsx`). They can close it and go on browsing.
 */
export function EligibilityGate({
  gate,
  ageThreshold,
  saving,
  error,
  onConfirm,
  onUnderage,
  onRetry,
  onSignOut,
  visitor,
}: {
  gate: GateState;
  ageThreshold: number;
  saving: boolean;
  error: string | null;
  onConfirm: () => void;
  onUnderage: () => void;
  onRetry?: () => void;
  onSignOut?: () => void;
  /** Set before sign-in: there is no session to end, and the dialog can be closed. */
  visitor?: { onClose: () => void; onHaveAccount: () => void };
}) {
  const [age, setAge] = useState(false);
  const [terms, setTerms] = useState(false);
  if (gate === "hidden" || gate === "clear" || gate === "loading") return null;

  const openLegal = (doc: "terms" | "privacy") => {
    window.dispatchEvent(new CustomEvent("mantua:open-legal", { detail: doc }));
  };
  const stay = (e: Event) => {
    if (!visitor) e.preventDefault();
  };

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) visitor?.onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          data-testid="eligibility-gate"
          onEscapeKeyDown={stay}
          onPointerDownOutside={stay}
          onInteractOutside={stay}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 border border-border bg-panel-solid rounded-md p-6 shadow-2xl"
        >
          {gate === "required" && (
            <>
              <DialogTitle>Before you continue</DialogTitle>
              <DialogDescription className="mt-1.5">
                Please confirm both of the following to use Mantua.
              </DialogDescription>
              <label className="mt-5 flex items-start gap-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="confirm-age"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                  checked={age}
                  onChange={(e) => {
                    setAge(e.target.checked);
                  }}
                />
                <span>{ageStatement(ageThreshold)}</span>
              </label>
              <label className="mt-4 flex items-start gap-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="confirm-terms"
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                  checked={terms}
                  onChange={(e) => {
                    setTerms(e.target.checked);
                  }}
                />
                <span>{TERMS_STATEMENT}</span>
              </label>
              <p className="mt-3 pl-7 text-[12.5px] text-text-dim">
                Read the{" "}
                <button
                  type="button"
                  className="underline text-text cursor-pointer"
                  onClick={() => {
                    openLegal("terms");
                  }}
                >
                  Terms of Service
                </button>{" "}
                and the{" "}
                <button
                  type="button"
                  className="underline text-text cursor-pointer"
                  onClick={() => {
                    openLegal("privacy");
                  }}
                >
                  Privacy Policy
                </button>
                .
              </p>
              {error && (
                <p role="alert" className="mt-3 text-sm text-yellow">
                  {error}
                </p>
              )}
              <Button
                variant="primary"
                size="lg"
                className="mt-5 w-full"
                data-testid="eligibility-continue"
                disabled={!canContinue({ age, terms, saving })}
                onClick={onConfirm}
              >
                {saving ? "Saving…" : "Continue"}
              </Button>
              <div className="mt-4 flex items-center justify-between text-[12.5px] text-text-dim">
                <button
                  type="button"
                  data-testid="eligibility-underage"
                  className="underline cursor-pointer disabled:opacity-50"
                  disabled={saving}
                  onClick={onUnderage}
                >
                  I am under {String(ageThreshold)}
                </button>
                <button
                  type="button"
                  className="underline cursor-pointer"
                  onClick={visitor ? visitor.onHaveAccount : onSignOut}
                >
                  {visitor ? "I already have an account" : "Sign out"}
                </button>
              </div>
              {visitor && (
                <Button
                  variant="ghost"
                  size="lg"
                  className="mt-3 w-full"
                  data-testid="eligibility-not-now"
                  onClick={visitor.onClose}
                >
                  Not now, keep browsing
                </Button>
              )}
            </>
          )}
          {gate === "blocked" && (
            <>
              <DialogTitle>Not eligible</DialogTitle>
              <DialogDescription className="mt-1.5" data-testid="eligibility-blocked">
                {AGE_FAILURE}
              </DialogDescription>
              <p className="mt-3 text-[12.5px] text-text-dim">
                If this is a mistake, write to{" "}
                <a href={`mailto:${CONTACT_EMAIL}`} className="underline text-text">
                  {CONTACT_EMAIL}
                </a>{" "}
                and we will review it.
              </p>
              <Button
                variant="ghost"
                size="lg"
                className="mt-5 w-full"
                onClick={visitor ? visitor.onClose : onSignOut}
              >
                {visitor ? "Keep browsing" : "Sign out"}
              </Button>
            </>
          )}
          {gate === "unavailable" && (
            <>
              <DialogTitle>We couldn’t check your eligibility</DialogTitle>
              <DialogDescription className="mt-1.5" data-testid="eligibility-unavailable">
                Mantua is unavailable until this check succeeds. Please try again.
              </DialogDescription>
              <Button
                variant="primary"
                size="lg"
                className="mt-5 w-full"
                data-testid="eligibility-retry"
                onClick={onRetry}
              >
                Try again
              </Button>
              <Button variant="ghost" size="lg" className="mt-2 w-full" onClick={onSignOut}>
                Sign out
              </Button>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
