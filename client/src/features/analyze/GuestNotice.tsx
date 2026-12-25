import { Button } from "@/components/ui/button.tsx";
import type { Turn } from "./analyze-turns.ts";
import { guestNotice } from "./guest-notice.ts";

/** Where a signed-out visitor stands: what they may ask, or the way to go on. */
export function GuestNotice({
  turns,
  remaining,
}: {
  turns: readonly Turn[];
  remaining: number | null;
}) {
  const notice = guestNotice(turns, remaining);
  if (!notice) return null;
  return (
    <div
      role="status"
      data-testid="guest-notice"
      className="flex flex-col items-start gap-2.5 rounded-md border border-border-soft bg-bg-elev px-3.5 py-3 text-[13px] leading-snug text-text-dim"
    >
      <p>{notice.text}</p>
      {notice.signIn && (
        <Button
          variant="primary"
          size="lg"
          onClick={() => {
            window.dispatchEvent(new Event("mantua:open-login"));
          }}
        >
          Sign in to continue
        </Button>
      )}
    </div>
  );
}
