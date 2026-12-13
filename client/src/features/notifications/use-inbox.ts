import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api.ts";
import { newArrivals, type InboxItem } from "./inbox-core.ts";

interface InboxResponse {
  items: InboxItem[];
  unread: number;
}

/** How often the bell checks for new notifications while the tab is visible. */
const REFRESH_MS = 20_000;
const TOAST_MS = 6_000;
const AFTER_ACTION_MS = 1_500;

export interface Inbox {
  items: InboxItem[];
  unread: number;
  /** New arrivals shown briefly on screen; each leaves on its own. */
  toasts: InboxItem[];
  dismissToast: (id: string) => void;
  markRead: (ids: string[]) => void;
  markAllRead: () => void;
  refresh: () => void;
}

/**
 * The signed-in user's notifications as React state (owner, 2026-12-13).
 * Reads `/api/notifications` on mount, every 20 seconds while the tab is
 * visible, when the tab regains focus, and shortly after a trade or agent
 * action finishes, so its confirmation shows without waiting for the timer.
 */
export function useInbox(enabled: boolean): Inbox {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState<InboxItem[]>([]);
  const known = useRef<Set<string> | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refresh = useCallback(() => {
    if (!enabled || document.visibilityState === "hidden") return;
    api
      .get<InboxResponse>("/api/notifications?limit=30")
      .then((res) => {
        const fresh = newArrivals(known.current, res.items);
        known.current = new Set([...(known.current ?? []), ...res.items.map((i) => i.id)]);
        setItems(res.items);
        setUnread(res.unread);
        if (fresh.length > 0) {
          setToasts((prev) => [...prev, ...fresh].slice(-3));
          for (const t of fresh) {
            window.setTimeout(() => {
              dismissToast(t.id);
            }, TOAST_MS);
          }
        }
      })
      .catch(() => {
        // Offline or the API is down: the bell keeps what it has.
      });
  }, [enabled, dismissToast]);

  useEffect(() => {
    if (!enabled) return;
    const first = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, REFRESH_MS);
    // A trade or agent action just finished (the app already announces it
    // to refresh the portfolio): look a moment later, once the server has
    // stored its notification, so the confirmation shows without waiting.
    const soon = () => window.setTimeout(refresh, AFTER_ACTION_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener("mantua:notifications-refresh", refresh);
    window.addEventListener("mantua:refresh-portfolio", soon);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("mantua:notifications-refresh", refresh);
      window.removeEventListener("mantua:refresh-portfolio", soon);
    };
  }, [enabled, refresh]);

  const send = useCallback((body: { all: true } | { ids: string[] }) => {
    api
      .post<{ unread: number }>("/api/notifications/read", body)
      .then((res) => {
        setUnread(res.unread);
      })
      .catch(() => {
        // The next refresh shows the true state.
      });
  }, []);

  const markRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      setItems((prev) => prev.map((i) => (ids.includes(i.id) ? { ...i, read: true } : i)));
      setUnread((n) => Math.max(0, n - ids.length));
      send({ ids });
    },
    [send],
  );

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
    setUnread(0);
    send({ all: true });
  }, [send]);

  return { items, unread, toasts, dismissToast, markRead, markAllRead, refresh };
}
