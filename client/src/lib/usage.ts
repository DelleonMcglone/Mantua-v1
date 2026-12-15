import { API_BASE } from "./api.ts";
import { createUsage, type UsageName } from "./usage-core.ts";

/**
 * The app's one usage recorder (see usage-core.ts for what is sent). The
 * request is sent without the sign-in token or cookies, is never awaited
 * and never surfaces an error: counting must not slow or break a page.
 */
function send(name: UsageName, elapsedMs?: number): void {
  try {
    const surface = window.matchMedia("(max-width: 767px)").matches ? "phone" : "desktop";
    void fetch(`${API_BASE}/api/usage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        elapsedMs === undefined ? { name, surface } : { name, surface, elapsedMs },
      ),
      credentials: "omit",
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // No fetch or matchMedia: nothing is counted.
  }
}

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export const usage = createUsage({
  send,
  sinceLoad: () => Math.round(performance.now()),
  storage: tabStorage(),
});
