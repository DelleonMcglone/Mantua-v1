import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api, ApiError } from "@/lib/api.ts";
import { CONFIRM_WORD, statusLine, type DeletionStatus } from "./deletion-core.ts";

const PATH = "/api/account/deletion";

/**
 * D-191 item 6 — deleting one's own account, at the foot of the profile:
 * what goes, what stays, a typed confirmation, and a way back until the
 * waiting period ends.
 */
export function DeleteAccountSection() {
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let current = true;
    api
      .get<DeletionStatus>(PATH)
      .then((s) => {
        if (current) setStatus(s);
      })
      .catch(() => {
        // The button still works; asking again returns the open request.
      });
    return () => {
      current = false;
    };
  }, []);

  const send = async (call: () => Promise<DeletionStatus>) => {
    setBusy(true);
    setProblems([]);
    try {
      setStatus(await call());
      setAsking(false);
      setTyped("");
    } catch (err) {
      const details = err instanceof ApiError ? err.details : undefined;
      setProblems(
        Array.isArray(details)
          ? (details as { message: string }[]).map((d) => d.message)
          : [err instanceof ApiError ? err.message : "Something went wrong. Try again."],
      );
    } finally {
      setBusy(false);
    }
  };

  const request = status?.request ?? null;
  const days = status?.graceDays ?? 14;
  return (
    <section
      data-testid="delete-account"
      className="mt-6 border-t border-border-soft pt-4 text-[12.5px] leading-relaxed text-text-dim"
    >
      {request ? (
        <div data-testid="deletion-status" role="status">
          <p className="text-text">{statusLine(request)}</p>
          {request.waitingFor.map((w) => (
            <p key={w.code}>{w.message}</p>
          ))}
          {request.status === "scheduled" && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-3 min-h-11 w-full"
              disabled={busy}
              onClick={() => void send(() => api.delete<DeletionStatus>(PATH, {}))}
            >
              Keep my account
            </Button>
          )}
        </div>
      ) : !asking ? (
        <Button
          variant="ghost"
          size="sm"
          className="min-h-11 w-full"
          onClick={() => {
            setAsking(true);
          }}
        >
          <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete account
        </Button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed === CONFIRM_WORD)
              void send(() => api.post<DeletionStatus>(PATH, { confirm: CONFIRM_WORD }));
          }}
        >
          <h3 className="text-[14px] font-medium text-text">Delete your account</h3>
          <p className="mt-2">
            This deletes your login, conversations, settings, comments and activity history. Trade
            records stay under your wallet address, without your login or email address.
          </p>
          <p className="mt-2">
            You also lose access to the wallet Mantua made for you and to your agent&rsquo;s wallet.
            Move everything out of both first, on every network.
          </p>
          <p className="mt-2">
            We wait {days} days before deleting. You can change your mind until then.
          </p>
          <label className="mt-3 block text-text" htmlFor="delete-account-confirm">
            Type {CONFIRM_WORD} to confirm
          </label>
          <Input
            id="delete-account-confirm"
            className="mt-1 h-11"
            autoComplete="off"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
            }}
          />
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 flex-1"
              onClick={() => {
                setAsking(false);
                setTyped("");
                setProblems([]);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              className="min-h-11 flex-1"
              disabled={busy || typed !== CONFIRM_WORD}
            >
              Delete account
            </Button>
          </div>
        </form>
      )}
      {problems.length > 0 && (
        <div role="alert" className="mt-3 text-red">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
    </section>
  );
}
