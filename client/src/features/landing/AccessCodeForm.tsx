import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import type { AccessFormState } from "./landing-core.ts";

interface Props {
  /** Checks the code on the server; on success the app opens behind it. */
  onSubmit: (code: string) => Promise<{ kind: "granted" } | { kind: "error"; message: string }>;
}

/** The private-beta access code: one field, one button, a short error. */
export function AccessCodeForm({ onSubmit }: Props) {
  const [code, setCode] = useState("");
  const [state, setState] = useState<AccessFormState>({ kind: "idle" });
  const ready = code.trim().length > 0;

  const submit = async () => {
    if (!ready || state.kind === "sending") return;
    setState({ kind: "sending" });
    const reply = await onSubmit(code.trim());
    // On success the page is replaced by the app, so only an error lands here.
    if (reply.kind === "error") {
      setState(reply);
      setCode("");
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="mx-auto flex w-full max-w-md flex-col gap-2 sm:flex-row sm:flex-wrap"
      data-testid="access-form"
    >
      <label htmlFor="access-code" className="sr-only">
        Access code
      </label>
      <Input
        id="access-code"
        type="password"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder="Access code"
        value={code}
        aria-invalid={state.kind === "error"}
        aria-describedby={state.kind === "error" ? "access-error" : undefined}
        onChange={(e) => {
          setCode(e.target.value);
          if (state.kind === "error") setState({ kind: "idle" });
        }}
        className="h-11 flex-1 rounded-md border border-white/20 bg-black/40 px-4 text-[15px] text-white placeholder:text-white/40 backdrop-blur"
      />
      <Button
        type="submit"
        variant="primary"
        disabled={!ready || state.kind === "sending"}
        className="h-11 px-6 text-[14px]"
      >
        {state.kind === "sending" ? "Checking…" : "Enter"}
      </Button>
      {state.kind === "error" && (
        <p id="access-error" role="alert" className="basis-full text-center text-[13px] text-red">
          {state.message}
        </p>
      )}
    </form>
  );
}
