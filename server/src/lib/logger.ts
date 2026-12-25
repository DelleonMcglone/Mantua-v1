import pino from "pino";
import { env } from "../env.ts";

/**
 * SEC-009 — pino-http serializes every request's headers, so without this
 * list each log line carried the caller's `Authorization` header (Privy
 * access tokens, the cron secret cron-job.org sends every few minutes, the
 * operator key) and cookies. Paths are pino redact paths over the
 * serialized request/response and over any object logged directly.
 * Vercel adds its own to every request it hands on: the deployment's OIDC
 * token and the signatures of its proxy (also inside `forwarded`).
 */
export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-mantua-load-test"]',
  'req.headers["x-circle-signature"]',
  'req.headers["x-vercel-oidc-token"]',
  'req.headers["x-vercel-proxy-signature"]',
  'req.headers["x-vercel-sc-headers"]',
  "req.headers.forwarded",
  'res.headers["set-cookie"]',
  "headers.authorization",
  "headers.cookie",
] as const;

export const loggerOptions: pino.LoggerOptions = {
  level: env.NODE_ENV === "production" ? "info" : "debug",
  redact: { paths: [...LOG_REDACT_PATHS], censor: "[redacted]" },
};

export const logger = pino({
  ...loggerOptions,
  ...(env.NODE_ENV === "development"
    ? { transport: { target: "pino-pretty", options: { colorize: true } } }
    : {}),
});
