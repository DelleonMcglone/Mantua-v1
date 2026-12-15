/**
 * SEC-008 — the server POSTs every notification to the subscription's
 * endpoint URL, which the browser (i.e. the caller) supplies. Without a host
 * check, a signed-in user could register any https URL and have the server
 * send requests to it on every alert (server-side request forgery). Real
 * subscriptions come only from the browsers' push services, listed here.
 */
const PUSH_SERVICE_HOST_SUFFIXES = [
  "fcm.googleapis.com", // Chrome, Edge (Chromium), Opera, Brave, Samsung Internet
  "push.services.mozilla.com", // Firefox (updates.push.services.mozilla.com)
  "push.apple.com", // Safari / iOS web push (web.push.apple.com)
  "notify.windows.com", // legacy Edge / WNS
] as const;

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}
