import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import {
  badgeText,
  INBOX_FILTERS,
  labelOf,
  matchesFilter,
  timeAgo,
  type InboxFilter,
  type InboxItem,
} from "./inbox-core.ts";
import { useInbox } from "./use-inbox.ts";
import { AgentActivityDetail } from "./AgentActivityDetail.tsx";

const DOT: Record<string, string> = {
  success: "bg-green",
  warning: "bg-amber",
  error: "bg-red",
  info: "bg-accent",
};

/** Opens the page a notification points at (App.tsx listens). */
function open(item: InboxItem): void {
  window.dispatchEvent(new CustomEvent("mantua:open-launch-url", { detail: item.url }));
}

/**
 * The header's notification bell (owner, 2026-12-13): an unread count, a
 * panel with the latest activity under three tabs, and a brief toast for
 * each notification that arrives while the app is open. Every row is a
 * recorded event from the server; nothing here is written by the chat.
 */
export function NotificationBell() {
  const inbox = useInbox(true);
  const [isOpen, setIsOpen] = useState(false);
  const [reasoning, setReasoning] = useState<InboxItem | null>(null);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Outside press and Escape close the panel, like the app's other menus.
  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  const shown = useMemo(
    () => inbox.items.filter((i) => matchesFilter(i, filter)),
    [inbox.items, filter],
  );
  const badge = badgeText(inbox.unread);

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="icon"
        size="icon"
        aria-label={
          inbox.unread > 0 ? `Notifications, ${String(inbox.unread)} unread` : "Notifications"
        }
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        data-testid="notification-bell"
        className="relative"
        onClick={() => {
          setNow(Date.now());
          if (!isOpen) inbox.refresh();
          setIsOpen((v) => !v);
        }}
      >
        <Bell className="h-[18px] w-[18px]" />
        {badge && (
          <span
            data-testid="notification-badge"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-white"
          >
            {badge}
          </span>
        )}
      </Button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications"
          data-testid="notification-panel"
          className="absolute right-0 top-full z-40 mt-2 flex max-h-[70vh] w-[min(380px,calc(100vw-24px))] flex-col rounded-md border border-border bg-panel-solid shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 px-4 pt-3.5">
            <div>
              <div className="text-[14px] font-semibold">Notifications</div>
              <div className="text-[12px] text-text-dim">
                {inbox.unread > 0 ? `${String(inbox.unread)} unread` : "You're all caught up"}
              </div>
            </div>
            {inbox.unread > 0 && (
              <button
                type="button"
                className="cursor-pointer border-none bg-transparent p-0 text-[12px] text-accent"
                onClick={inbox.markAllRead}
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="flex gap-1.5 px-4 py-3" role="tablist" aria-label="Filter notifications">
            {INBOX_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                }}
                className={`min-h-8 cursor-pointer rounded-full border px-3 text-[12px] ${
                  filter === f.id
                    ? "border-accent bg-chip text-text"
                    : "border-border-soft bg-transparent text-text-dim"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-auto border-t border-border-soft">
            {shown.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-text-dim">
                {filter === "all"
                  ? "Nothing yet. Trades, your agent's actions and settlements will show up here."
                  : "Nothing under this tab yet."}
              </p>
            ) : (
              shown.map((item) => (
                <div key={item.id} className="border-b border-border-soft last:border-b-0">
                  <button
                    type="button"
                    data-testid="notification-row"
                    data-unread={item.read ? "false" : "true"}
                    onClick={() => {
                      if (!item.read) inbox.markRead([item.id]);
                      setIsOpen(false);
                      open(item);
                    }}
                    className="flex w-full cursor-pointer gap-3 border-0 bg-transparent px-4 py-3 text-left hover:bg-row-hover"
                  >
                    <span
                      aria-hidden
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        item.read ? "bg-transparent" : (DOT[item.tone] ?? "bg-accent")
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-[13px] leading-snug ${item.read ? "text-text-dim" : "font-semibold text-text"}`}
                      >
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] leading-snug text-text-dim">
                        {item.body}
                      </span>
                      <span className="mt-1 block text-[11px] text-text-mute">
                        {labelOf(item)} · {timeAgo(item.createdAt, now)}
                      </span>
                    </span>
                  </button>
                  {item.detail && (
                    <button
                      type="button"
                      data-testid="notification-reasoning"
                      onClick={() => {
                        if (!item.read) inbox.markRead([item.id]);
                        setIsOpen(false);
                        setReasoning(item);
                      }}
                      className="mb-2 ml-9 min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[12.5px] font-medium text-accent hover:underline md:min-h-0"
                    >
                      View agent reasoning
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {reasoning?.detail && (
        <AgentActivityDetail
          item={reasoning}
          detail={reasoning.detail}
          onClose={() => {
            setReasoning(null);
          }}
        />
      )}

      {/* The open panel already shows what a toast would. */}
      {!isOpen && inbox.toasts.length > 0 && (
        <div
          className="fixed right-3 top-16 z-50 flex w-[min(340px,calc(100vw-24px))] flex-col gap-2"
          aria-live="polite"
        >
          {inbox.toasts.map((t) => (
            <div
              key={t.id}
              role="status"
              data-testid="notification-toast"
              className="flex gap-3 rounded-md border border-border bg-panel-solid px-3.5 py-3 shadow-xl"
            >
              <span
                aria-hidden
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[t.tone] ?? "bg-accent"}`}
              />
              <button
                type="button"
                className="min-w-0 flex-1 cursor-pointer border-none bg-transparent p-0 text-left"
                onClick={() => {
                  inbox.markRead([t.id]);
                  inbox.dismissToast(t.id);
                  open(t);
                }}
              >
                <span className="block text-[13px] font-semibold leading-snug text-text">
                  {t.title}
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-text-dim">
                  {t.body}
                </span>
                <span className="mt-1 block text-[11px] text-text-mute">{labelOf(t)}</span>
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                className="h-6 w-6 shrink-0 cursor-pointer border-none bg-transparent p-0 text-text-mute"
                onClick={() => {
                  inbox.dismissToast(t.id);
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
