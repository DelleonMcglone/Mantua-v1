/**
 * Who a signed-out question is counted against. The browser holds a random
 * httpOnly cookie; the server stores only its hash. A request without one
 * (cookies blocked, or a script) is counted against its network instead, so
 * leaving the cookie out never gives a fresh allowance per request.
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { env } from "../../env.ts";
import { GUEST_WINDOW_DAYS } from "./allowance.ts";

export const GUEST_COOKIE = "mantua_guest";
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export interface GuestIdentity {
  guestKey: string;
  networkKey: string;
  /** The browser's cookie, when it sent a usable one. */
  token: string | null;
}

function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of header?.split(";") ?? []) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** Keyed, because an unkeyed hash of an IPv4 address can be reversed by trying them all. */
function networkKeyOf(ip: string): string {
  const key = createHmac("sha256", env.PRIVY_APP_SECRET).update("mantua-guest-network:v1").digest();
  return createHmac("sha256", key).update(ipKeyGenerator(ip)).digest("hex");
}

const guestKeyOf = (token: string): string =>
  createHash("sha256").update(`mantua-guest:v1:${token}`).digest("hex");

export function guestIdentity(req: Request): GuestIdentity {
  const networkKey = networkKeyOf(req.ip ?? "");
  const sent = cookieValue(req.get("cookie"), GUEST_COOKIE);
  const token = sent !== null && TOKEN.test(sent) ? sent : null;
  return { guestKey: token ? guestKeyOf(token) : `net:${networkKey}`, networkKey, token };
}

/** A new browser's identity; the caller sets its cookie. */
export function newGuest(req: Request): GuestIdentity & { token: string } {
  const token = randomBytes(32).toString("base64url");
  return { guestKey: guestKeyOf(token), networkKey: networkKeyOf(req.ip ?? ""), token };
}

/** Set, or extend, the browser's cookie so it outlives the allowance window. */
export function setGuestCookie(res: Response, token: string): void {
  res.cookie(GUEST_COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api",
    maxAge: (GUEST_WINDOW_DAYS + 1) * 24 * 60 * 60 * 1000,
  });
}
