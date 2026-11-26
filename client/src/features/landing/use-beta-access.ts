import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE } from "@/lib/api.ts";
import {
  ACCESS_HINT_KEY,
  readAccessReply,
  readAccessStatus,
  type BetaAccess,
} from "./landing-core.ts";

function readHint(): boolean {
  try {
    return localStorage.getItem(ACCESS_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function writeHint(granted: boolean): void {
  try {
    if (granted) localStorage.setItem(ACCESS_HINT_KEY, "1");
    else localStorage.removeItem(ACCESS_HINT_KEY);
  } catch {
    // Storage unavailable — the cookie still remembers; the next load asks.
  }
}

const URL_PATH = `${API_BASE}/api/beta-access`;

/**
 * This browser's private-beta access. A remembered entry lets the app paint
 * straight away; the server is asked on every load either way, and its
 * "no" (the code changed, the cookie was cleared) closes the gate again. A
 * failed check keeps what the browser had — and with nothing remembered,
 * the gate stays closed.
 */
export function useBetaAccess(): {
  access: BetaAccess;
  submit: (code: string) => Promise<{ kind: "granted" } | { kind: "error"; message: string }>;
} {
  const [access, setAccess] = useState<BetaAccess>(() => (readHint() ? "granted" : "checking"));
  // A code accepted in this page load outranks a status check that was
  // already in flight without the cookie.
  const enteredRef = useRef(false);

  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      let next: "granted" | "denied" | null = null;
      try {
        const res = await fetch(URL_PATH, { cache: "no-store", signal: ctrl.signal });
        const body = (await res.json().catch(() => null)) as { granted?: unknown } | null;
        next = readAccessStatus(res.status, body);
      } catch {
        next = null;
      }
      if (ctrl.signal.aborted || enteredRef.current) return;
      if (next) writeHint(next === "granted");
      setAccess((prev) => next ?? (prev === "checking" ? "denied" : prev));
    })();
    return () => {
      ctrl.abort();
    };
  }, []);

  const submit = useCallback(async (code: string) => {
    let reply: ReturnType<typeof readAccessReply>;
    try {
      const res = await fetch(URL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = (await res.json().catch(() => null)) as Parameters<typeof readAccessReply>[1];
      reply = readAccessReply(res.status, body);
    } catch {
      reply = readAccessReply(0, null);
    }
    if (reply.kind === "granted") {
      enteredRef.current = true;
      writeHint(true);
      setAccess("granted");
    }
    return reply;
  }, []);

  return { access, submit };
}
