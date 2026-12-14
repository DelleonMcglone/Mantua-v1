/**
 * Email delivery for notifications (owner's spec, 2026-12-13, P2: "optional
 * summaries and critical alerts"; asked for 2026-12-14).
 *
 * Off until the user turns it on. Two things are emailed: the daily
 * summary, and a trade or agent action that failed. Everything else stays
 * in the app. Sent through Resend like the waitlist confirmation
 * (lib/waitlist/confirmation.ts); without a key nothing is sent.
 */
import { DEFAULT_SENDER, senderHeader } from "../waitlist/confirmation.ts";
import type { InboxItem } from "./inbox.ts";

const SITE = "https://www.mantua.ai";
const FOOTER =
  "You get this because email notifications are on in your Mantua profile. " +
  "Turn them off there under Notifications.";

/**
 * @param item a notification that was just stored
 * @returns whether it is one of the two kinds that are emailed
 */
export function emailWanted(item: Pick<InboxItem, "topic" | "tone">): boolean {
  return item.topic === "summary" || item.tone === "error";
}

/**
 * @param stored the user's saved preferences
 * @returns whether the user turned email on; off unless they did
 */
export function emailOn(stored: unknown): boolean {
  return (
    typeof stored === "object" && stored !== null && (stored as { email?: unknown }).email === true
  );
}

/**
 * @param address an email address
 * @returns it with the name mostly hidden, for showing back to its owner
 */
export function maskEmail(address: string): string {
  const [name = "", domain = ""] = address.split("@");
  return `${name.slice(0, 1)}${"•".repeat(Math.min(Math.max(name.length - 1, 1), 6))}@${domain}`;
}

const esc = (t: string): string =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The message for one notification: subject, plain text and HTML. */
export function notificationEmail(item: Pick<InboxItem, "title" | "body" | "url" | "mode">): {
  subject: string;
  text: string;
  html: string;
} {
  const link = `${SITE}${item.url.startsWith("/") ? item.url : "/"}`;
  const subject = `${item.title}${item.mode === "paper" ? " (paper)" : ""}`;
  const font = "font:15px/1.5 Inter,Helvetica,Arial,sans-serif;color:#1a1a24";
  return {
    subject,
    text: [item.title, "", item.body, "", `Open Mantua: ${link}`, "", FOOTER].join("\n"),
    html: [
      `<div style="max-width:560px;margin:0 auto;padding:28px 20px">`,
      `<p style="margin:0 0 10px;font:700 20px/1.3 Inter,Helvetica,Arial,sans-serif;color:#1a1a24">${esc(item.title)}</p>`,
      `<p style="margin:0 0 16px;${font}">${esc(item.body)}</p>`,
      `<p style="margin:0 0 22px;${font}"><a href="${esc(link)}" style="color:#6e4fe0">Open Mantua</a></p>`,
      `<p style="margin:0;font:12px/1.5 Inter,Helvetica,Arial,sans-serif;color:#6b6b7b">${esc(FOOTER)}</p>`,
      `</div>`,
    ].join(""),
  };
}

export interface EmailDeps {
  apiKey: string | undefined;
  sender?: string | undefined;
  fetch: typeof fetch;
}

/** Send one notification by email. Never throws. */
export async function sendNotificationEmail(
  to: string,
  item: Pick<InboxItem, "title" | "body" | "url" | "mode" | "tag">,
  deps: EmailDeps,
): Promise<{ id: string } | { skipped: "no_key" } | { error: string }> {
  if (!deps.apiKey) return { skipped: "no_key" };
  const sender = deps.sender ?? DEFAULT_SENDER;
  const mail = notificationEmail(item);
  try {
    const res = await deps.fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${deps.apiKey}`,
        "content-type": "application/json",
        // Resend drops a second send of the same key within a day.
        "idempotency-key": `notif-${item.tag}-${to}`.slice(0, 256),
      },
      body: JSON.stringify({
        from: senderHeader(sender),
        to: [to],
        reply_to: sender,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }),
    });
    if (!res.ok) return { error: `resend ${String(res.status)}` };
    const body = (await res.json()) as { id?: string };
    return { id: body.id ?? "unknown" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
