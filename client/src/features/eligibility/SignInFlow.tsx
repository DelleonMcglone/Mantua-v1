import { useEffect, useState } from "react";
import { usePrivy } from "@privy-io/react-auth";
import { LoginModal } from "@/components/auth/LoginModal.tsx";
import { EligibilityGate } from "./EligibilityGate.tsx";
import {
  browserStorage,
  CURRENT_DECLARATION,
  dropDeclaration,
  firstSignInStep,
  keepDeclaration,
  markUnderage,
  type SignInStep,
} from "./pending-attestation.ts";

const firstStep = (): SignInStep =>
  firstSignInStep(browserStorage("sessionStorage"), browserStorage("localStorage"), Date.now());

/**
 * Every way into an account (D-201): the age and Terms confirmation, then
 * the usual login. The confirmation is recorded once there is an account
 * (`use-eligibility.ts`). Someone who says they have an account goes
 * straight to the login; if theirs has no confirmation on record, the
 * signed-in gate asks. Declining, at either step, withdraws the confirmation
 * and leaves the visitor browsing.
 *
 * The login modal stays mounted throughout: its hooks finish a Google
 * sign-in when the page comes back.
 */
export function SignInFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { authenticated } = usePrivy();
  const [step, setStep] = useState<SignInStep>(firstStep);
  // Each opening starts from what is known then, not from last time's step.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setStep(firstStep());
  }
  useEffect(() => {
    if (open && authenticated) onClose();
  }, [open, authenticated, onClose]);

  const showing = open && !authenticated;
  return (
    <>
      {showing && step !== "login" && (
        <EligibilityGate
          gate={step === "blocked" ? "blocked" : "required"}
          ageThreshold={CURRENT_DECLARATION.ageThreshold}
          saving={false}
          error={null}
          onConfirm={() => {
            keepDeclaration(browserStorage("sessionStorage"), Date.now());
            setStep("login");
          }}
          onUnderage={() => {
            markUnderage(browserStorage("sessionStorage"));
            setStep("blocked");
          }}
          visitor={{
            onClose,
            onHaveAccount: () => {
              setStep("login");
            },
          }}
        />
      )}
      <LoginModal
        open={showing && step === "login"}
        onClose={onClose}
        onDismiss={() => {
          dropDeclaration(browserStorage("sessionStorage"));
          onClose();
        }}
      />
    </>
  );
}
