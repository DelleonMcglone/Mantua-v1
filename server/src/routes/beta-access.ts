/**
 * The landing page's private-beta access code (owner, 2026-11-26).
 *
 * `POST /api/beta-access` takes `{ code }` and compares it, here on the
 * server, to `BETA_ACCESS_CODE` (default in env.ts), so the code never
 * ships in the client bundle. A match sets a long-lived httpOnly cookie;
 * `GET /api/beta-access` answers whether this browser holds it, which is
 * how the client remembers a correct entry across visits.
 *
 * A soft gate, not security: it only decides whether the client shows the
 * landing page or the app. No other route reads the cookie — API auth
 * (Privy, the operator key, the cron secret, x402) is unchanged.
 *
 * The cookie's value is a hash of the code, so changing the code signs
 * every browser out of the beta, and the code itself is never stored.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { env } from "../env.ts";
import { accessCodeRateLimiter } from "../middleware/rate-limit.ts";

export const BETA_COOKIE = "mantua_beta";
/** One year: a correct entry is remembered, not asked for each visit. */
const COOKIE_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

const sha256 = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/** The cookie value for a code: never the code itself. */
export function accessToken(code: string): string {
  return sha256(`mantua-beta-access:v1:${code}`).toString("hex");
}

/** Constant-time comparison of two strings of any length. */
function sameString(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/** One cookie's value from a raw `Cookie` header (no cookie parser in the app). */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

const body = z.object({ code: z.string().trim().min(1).max(64) });

export interface BetaAccessDeps {
  /** The configured code (env, or a test's). */
  code: () => string;
  /** Mark the cookie Secure (production serves only https). */
  secure: () => boolean;
}

export function createBetaAccessRouter(overrides: Partial<BetaAccessDeps> = {}): Router {
  const deps: BetaAccessDeps = {
    code: () => env.BETA_ACCESS_CODE,
    secure: () => env.NODE_ENV === "production",
    ...overrides,
  };
  const router = Router();

  router.get("/api/beta-access", (req: Request, res: Response) => {
    const held = readCookie(req.get("cookie"), BETA_COOKIE);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ granted: held !== null && sameString(held, accessToken(deps.code())) });
  });

  router.post("/api/beta-access", accessCodeRateLimiter, (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store");
    const parsed = body.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter your access code.", code: "BAD_REQUEST" });
      return;
    }
    if (!sameString(parsed.data.code, deps.code())) {
      res.status(401).json({ error: "That code didn't work.", code: "WRONG_CODE" });
      return;
    }
    res.cookie(BETA_COOKIE, accessToken(deps.code()), {
      httpOnly: true,
      secure: deps.secure(),
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE_MS,
    });
    res.json({ ok: true });
  });

  return router;
}

export const betaAccessRouter = createBetaAccessRouter();
