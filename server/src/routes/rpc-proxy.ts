import { Router, type Request, type Response } from "express";
import { logger } from "../lib/logger.ts";
import { RPC_UPSTREAMS, recordRpcOutcome } from "../lib/rpc-client.ts";

export const rpcProxyRouter = Router();

/**
 * Same-origin JSON-RPC proxy for Arc Mainnet — the wallet-side answer to the
 * public hosts' per-IP rate limits.
 *
 * Privy's embedded wallet fills gas itself (its "RPC 0x4cef52 Custom
 * eth_gasPrice" errors originate inside the wallet, not viem), fetching the
 * chain's FIRST rpcUrl directly — so no client-side transport wrapper can
 * shield it. Instead the client registers `<origin>/api/rpc` as the chain's
 * primary RPC: every wallet-originated call lands here, where we rotate
 * across the public hosts server-side, retry on 429s, and serve
 * eth_gasPrice / eth_chainId from a short cache. The Privy iframe
 * (auth.privy.io) calls cross-origin, so CORS admits it.
 *
 * Abuse surface is bounded: fixed upstreams (never user-supplied), a method
 * whitelist, and the global per-IP rate limiter still applies. SEC-017 adds
 * a batch-size cap (one request can no longer fan out to thousands of
 * upstream calls) and replaces `Access-Control-Allow-Origin: *` with an
 * origin check, so another website cannot spend Mantua's RPC quota from its
 * visitors' browsers.
 */

// Phase 7 / R-006 — the same ordered list the viem client uses (primary,
// dedicated fallbacks, public backstop only where allowed), so the wallet
// path and the server path never diverge; outcomes score the shared
// per-host health that /api/status reports.
const UPSTREAMS = RPC_UPSTREAMS;

const ALLOWED_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_estimateGas",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_call",
  "eth_getBalance",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "eth_getCode",
  "eth_getLogs",
  "eth_sendRawTransaction",
  "web3_clientVersion",
]);

interface RpcCall {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: unknown;
}

/** 5s cache for hot, block-coarse values (gas price moves block-to-block at most). */
const hotCache = new Map<string, { value: unknown; expiresAt: number }>();
const HOT_METHODS: Record<string, number> = {
  eth_gasPrice: 5_000,
  eth_chainId: 300_000,
  eth_maxPriorityFeePerGas: 5_000,
  eth_blockNumber: 2_000,
};

/** SEC-017 — the most calls one JSON-RPC batch may carry (the client sends at most this many). */
export const MAX_RPC_BATCH = 100;

/** SEC-017 — why a request body must be refused before anything is forwarded, or null. */
export function rpcBatchRefusal(body: unknown): string | null {
  if (!Array.isArray(body)) return null;
  if (body.length === 0) return "Empty batch";
  if (body.length > MAX_RPC_BATCH) {
    return `Batch too large: ${String(body.length)} calls (at most ${String(MAX_RPC_BATCH)})`;
  }
  return null;
}

/** Privy's embedded-wallet iframe (auth.privy.io and its other hosts). */
const PRIVY_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*privy\.io$/;
/** Local development (the Vite dev server proxies /api from another port). */
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/**
 * SEC-017 — may a browser at `origin` call the proxy? The app's own host
 * (production and every preview, compared with the request's host), the
 * Privy iframe, and localhost outside production. A request with no Origin
 * header is not a cross-site browser call and is not affected.
 */
export function rpcOriginAllowed(
  origin: string,
  requestHost: string | undefined,
  production: boolean,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (requestHost && parsed.host === requestHost && parsed.protocol === "https:") return true;
  if (PRIVY_ORIGIN.test(origin)) return true;
  return !production && LOCAL_ORIGIN.test(origin);
}

function requestHost(req: Request): string | undefined {
  // Behind Vercel's proxy (trust proxy = 1) the public host is forwarded.
  const fwd = req.headers["x-forwarded-host"];
  const host = (Array.isArray(fwd) ? fwd[0] : fwd) ?? req.headers.host;
  return host?.split(",")[0]?.trim();
}

/** Set CORS for an allowed origin; returns false when the origin is refused. */
function setCors(req: Request, res: Response): boolean {
  res.setHeader("Vary", "Origin");
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (!rpcOriginAllowed(origin, requestHost(req), process.env["NODE_ENV"] === "production")) {
    return false;
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  return true;
}

async function forward(body: unknown): Promise<unknown> {
  let lastErr: unknown = null;
  for (const [index, url] of UPSTREAMS.entries()) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const json: unknown = await res.json().catch(() => null);
      if (json === null) {
        lastErr = new Error(`upstream ${url} returned non-JSON (${String(res.status)})`);
        recordRpcOutcome(index, false, lastErr);
        continue;
      }
      // Rotate to the next host on a rate-limit response (HTTP 429 or a
      // JSON-RPC -32011 "request limit reached").
      const rpcErr = (json as { error?: { code?: number; message?: string } }).error;
      if (
        res.status === 429 ||
        rpcErr?.code === -32011 ||
        /request limit/i.test(rpcErr?.message ?? "")
      ) {
        lastErr = new Error(`upstream ${url} rate-limited`);
        recordRpcOutcome(index, false, lastErr);
        continue;
      }
      recordRpcOutcome(index, true);
      return json;
    } catch (err) {
      lastErr = err;
      recordRpcOutcome(index, false, err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("all Arc RPC upstreams failed");
}

rpcProxyRouter.options("/api/rpc", (req: Request, res: Response) => {
  // A refused origin gets no CORS headers, so the browser blocks the call.
  setCors(req, res);
  res.status(204).end();
});

rpcProxyRouter.post("/api/rpc", async (req: Request, res: Response) => {
  if (!setCors(req, res)) {
    res.status(403).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Origin not allowed by proxy" },
    });
    return;
  }
  const body: unknown = req.body;
  const batchRefusal = rpcBatchRefusal(body);
  if (batchRefusal) {
    res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: batchRefusal },
    });
    return;
  }
  const calls: (RpcCall | null | undefined)[] = Array.isArray(body)
    ? (body as RpcCall[])
    : [body as RpcCall | null | undefined];

  for (const c of calls) {
    if (typeof c?.method !== "string" || !ALLOWED_METHODS.has(c.method)) {
      res.status(400).json({
        jsonrpc: "2.0",
        id: c?.id ?? null,
        error: { code: -32601, message: `Method not allowed by proxy: ${String(c?.method)}` },
      });
      return;
    }
  }

  try {
    // Serve single hot calls from cache (batches and everything else forward).
    if (!Array.isArray(body)) {
      const single = body as RpcCall;
      const ttl = HOT_METHODS[single.method ?? ""];
      const hasParams = Array.isArray(single.params) && single.params.length > 0;
      if (ttl && !hasParams) {
        const hit = hotCache.get(single.method ?? "");
        if (hit && hit.expiresAt > Date.now()) {
          res.json({ jsonrpc: "2.0", id: single.id ?? null, result: hit.value });
          return;
        }
        const json = (await forward(body)) as { result?: unknown };
        if (json.result !== undefined) {
          hotCache.set(single.method ?? "", { value: json.result, expiresAt: Date.now() + ttl });
        }
        res.json(json);
        return;
      }
    }
    res.json(await forward(body));
  } catch (err) {
    logger.warn({ err }, "rpc proxy: all upstreams failed");
    res.status(502).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32603, message: "All Arc RPC upstreams failed. Retry shortly." },
    });
  }
});
